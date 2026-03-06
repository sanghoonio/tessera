import { makeClient } from '@uwdata/mosaic-core';
import { Query, count, sql } from '@uwdata/mosaic-sql';
import type { Coordinator, Selection, MosaicClient, SelectionCounts } from './types';

export { createExpressionMetricClient } from './clients/expressionMetricClient';
export type { MetricType } from './clients/expressionMetricClient';

export const fetchGeneCols = async (
  coordinator: Coordinator,
  table: string,
): Promise<string[]> => {
  const result = await coordinator.query(
    Query.from(table + '_expr')
      .select('gene_name')
      .distinct()
      .orderby('gene_name'),
  );
  const genes: string[] = [];
  for (let i = 0; i < (result as any).numRows; i++) {
    genes.push((result as any).getChild('gene_name').get(i));
  }
  return genes;
};

export const fetchColumnValues = async (
  coordinator: Coordinator,
  table: string,
  column: string,
): Promise<string[]> => {
  const result = await coordinator.query(
    Query.from(table).select(column).groupby(column).orderby(column),
  );
  const values: string[] = [];
  for (let i = 0; i < (result as any).numRows; i++) {
    values.push((result as any).getChild(column).get(i));
  }
  return values;
};

export const fetchColumnCounts = async (
  coordinator: Coordinator,
  table: string,
  column: string,
): Promise<number> => {
  const result = await coordinator.query(
    Query.from(table).select({ count: count() }).groupby(column),
  );
  return (result as any).numRows;
};

export const fetchSelectedCellIds = (
  coordinator: Coordinator,
  table: string,
  selection: Selection,
): Promise<string[]> =>
  new Promise((resolve, reject) => {
    makeClient({
      coordinator,
      selection,
      query: (predicate) =>
        Query.from(table)
          .select({ cell_id: sql`CAST(cell_id AS VARCHAR)` })
          .distinct()
          .where(predicate),
      queryResult: (data: any) => {
        const ids: string[] = [];
        for (let i = 0; i < data.numRows; i++) {
          ids.push(data.getChild('cell_id').get(i));
        }
        resolve(ids);
      },
      queryError: (error) => reject(error),
    });
  });

export const fetchColumnCountsFilter = (
  coordinator: Coordinator,
  table: string,
  selection: Selection,
  column: string,
  columnValues: string[],
  setSelectionCounts: (updater: (prev: SelectionCounts) => SelectionCounts) => void,
): MosaicClient =>
  makeClient({
    coordinator,
    selection,
    query: (predicate) => {
      return Query.from(table)
        .select(column, { count: count() })
        .where(predicate)
        .groupby(column);
    },
    queryResult: (data: any) => {
      const cellCounts: Record<string, number> = {};
      let totalCount = 0;

      columnValues.forEach((val) => {
        cellCounts[val] = 0;
      });

      for (let i = 0; i < data.numRows; i++) {
        const val = data.getChild(column).get(i);
        const cnt = data.getChild('count').get(i);
        cellCounts[val] = cnt;
        totalCount += cnt;
      }

      setSelectionCounts((prev) => ({
        ...prev,
        filteredCells: totalCount,
        cellCounts,
      }));
    },
    queryError: (error) => {
      console.error('Selection query error:', error);
    },
  });
