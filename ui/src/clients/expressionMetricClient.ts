import { makeClient } from '@uwdata/mosaic-core';
import { Query, sql, count, avg } from '@uwdata/mosaic-sql';
import type { Coordinator, Selection, MosaicClient } from '../types';
import type { FilterExpr } from '@uwdata/mosaic-sql';

export type MetricType = 'rate' | 'mean' | 'cv' | 'fold';

interface ExpressionMetricResult {
  gene: string;
  value: number;
}

/**
 * Builds the cell_id subquery used by all expression metric queries.
 * Filters the main table by the active selection predicate, then
 * the expression table is joined via `cell_id IN (...)`.
 */
function cellIdSubquery(table: string, predicate: FilterExpr | undefined) {
  let q = Query.from(table).select('cell_id');
  if (predicate) q = q.where(predicate);
  return q;
}

function cellIdWhere(table: string, predicate: FilterExpr | undefined) {
  const sub = cellIdSubquery(table, predicate);
  return sql`CAST(cell_id AS VARCHAR) IN (SELECT CAST(cell_id AS VARCHAR) FROM (${sub}))`;
}

/**
 * Builds the metric-specific SELECT, HAVING, and ORDER BY for each metric type.
 */
function buildQuery(type: MetricType, table: string, predicate: FilterExpr | undefined) {
  const exprTable = `${table}_expr`;
  const where = cellIdWhere(table, predicate);

  switch (type) {
    case 'rate':
      return Query.from(exprTable)
        .select({
          gene_name: 'gene_name',
          expr_cells: sql`COUNT(CASE WHEN expr > 0 THEN 1 END)`,
          total_cells: count(),
        })
        .where(where)
        .groupby('gene_name')
        .orderby(sql`expr_cells DESC`)
        .limit(10);

    case 'mean':
      return Query.from(exprTable)
        .select({
          gene_name: 'gene_name',
          value: avg('expr'),
        })
        .where(where)
        .groupby('gene_name')
        .orderby(sql`value DESC`)
        .limit(10);

    case 'cv':
      return Query.from(exprTable)
        .select({
          gene_name: 'gene_name',
          value: sql`STDDEV(expr) / NULLIF(AVG(expr), 0)`,
        })
        .where(where)
        .groupby('gene_name')
        .having(sql`AVG(expr) > 1`)
        .orderby(sql`value DESC`)
        .limit(10);

    case 'fold': {
      const sub = cellIdSubquery(table, predicate);
      return Query.from(exprTable)
        .select({
          gene_name: 'gene_name',
          value: sql`
            AVG(CASE WHEN CAST(cell_id AS VARCHAR) IN (SELECT CAST(cell_id AS VARCHAR) FROM (${sub})) THEN expr ELSE NULL END) /
            NULLIF(AVG(CASE WHEN CAST(cell_id AS VARCHAR) NOT IN (SELECT CAST(cell_id AS VARCHAR) FROM (${sub})) THEN expr ELSE NULL END), 0)`,
        })
        .groupby('gene_name')
        .having(sql`AVG(expr) > 1`)
        .orderby(sql`value DESC`)
        .limit(10);
    }
  }
}

/**
 * Extracts result rows from Arrow table data, handling the rate metric's
 * special two-column computation.
 */
function parseResults(type: MetricType, data: any): ExpressionMetricResult[] {
  const results: ExpressionMetricResult[] = [];

  for (let i = 0; i < data.numRows; i++) {
    const gene = data.getChild('gene_name').get(i);

    if (type === 'rate') {
      const exprCells = data.getChild('expr_cells').get(i);
      const totalCells = data.getChild('total_cells').get(i);
      if (exprCells && totalCells) {
        results.push({ gene, value: (exprCells / totalCells) * 100 });
      }
    } else {
      const value = data.getChild('value').get(i);
      if (value) {
        results.push({ gene, value });
      }
    }
  }

  return results;
}

/**
 * Creates a Mosaic client that reactively queries expression metrics
 * (rate, mean, CV, or fold enrichment) based on the active selection.
 */
export function createExpressionMetricClient(
  coordinator: Coordinator,
  table: string,
  selection: Selection,
  metricType: MetricType,
  onResult: (results: ExpressionMetricResult[]) => void,
): MosaicClient {
  return makeClient({
    coordinator,
    selection,
    filterStable: false,
    query: (predicate) => buildQuery(metricType, table, predicate),
    queryResult: (data: any) => {
      onResult(parseResults(metricType, data));
    },
    queryError: (error) => {
      console.error(`Expression ${metricType} query error:`, error);
    },
  });
}
