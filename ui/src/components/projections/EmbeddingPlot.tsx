import { EmbeddingViewMosaic } from 'embedding-atlas/react';
import { useState, useEffect, useMemo, useRef } from 'react';
import * as vg from '@uwdata/vgplot';
import { isIn, sql, Query } from '@uwdata/mosaic-sql';
import { interpolatePalette } from '../../utils';
import {
  pointInPolygonPredicate,
  boundingRect,
} from '../../utils/predicates';
import type { Coordinator, Selection } from '../../types';

interface BinBoundary {
  min: number;
  max: number;
}

interface EmbeddingPlotProps {
  coordinator: Coordinator;
  table: string;
  isReady: boolean;
  fillType: 'ordinal' | 'continuous';
  fillExpression: string;
  categoryDomain?: string[];
  colorPalette: string[];
  binCount?: number;
  legendTitle: string;
  $embeddingFilter: Selection;
  $umapBrush: Selection;
  $legendBrush: Selection;
  legendPosition: string;
  resetKey: number;
  showSelectionCircles?: boolean;
}

export function EmbeddingPlot({
  coordinator,
  table,
  isReady,
  fillType,
  fillExpression,
  categoryDomain,
  colorPalette,
  binCount = 8,
  legendTitle,
  $embeddingFilter,
  $umapBrush,
  $legendBrush,
  legendPosition,
  resetKey,
  showSelectionCircles = true,
}: EmbeddingPlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [viewReady, setViewReady] = useState(false);
  const [activeViewName, setActiveViewName] = useState('');
  const viewCounter = useRef(0);

  const [rangeSelectionValue, setRangeSelectionValue] = useState<any>(
    undefined,
  );
  const [pinnedCategories, setPinnedCategories] = useState<number[]>([]);
  const [selectedPoints, setSelectedPoints] = useState<any[]>([]);

  // For ordinal without known domain
  const [computedDomain, setComputedDomain] = useState<string[]>([]);
  // For continuous: bin boundaries (for legend labels)
  const [binBoundaries, setBinBoundaries] = useState<BinBoundary[]>([]);
  // For continuous: quantile cutpoints (for predicate generation)
  const [cutpoints, setCutpoints] = useState<number[]>([]);

  const effectiveDomain = categoryDomain || computedDomain;

  const categoryColors = useMemo(() => {
    if (fillType === 'continuous') {
      // Use actual bin count (may differ from binCount prop due to tied quantiles)
      const n = binBoundaries.length > 0 ? binBoundaries.length : binCount;
      return interpolatePalette(colorPalette, n);
    }
    return effectiveDomain.map(
      (_, i) => colorPalette[i % colorPalette.length],
    );
  }, [fillType, effectiveDomain, colorPalette, binCount, binBoundaries.length]);

  // Measure own container width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setContainerWidth(entries[0].contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = containerWidth;
  const height = (containerWidth * 11) / 16;

  // Create VIEW with atlas_category column.
  // Each fill gets a uniquely-named view so the coordinator/embedding-atlas
  // never serves cached data from a previous fill's VIEW definition.
  useEffect(() => {
    if (!isReady) return;

    let cancelled = false;
    viewCounter.current += 1;
    const vName = `${table}_atlas_v${viewCounter.current}`;
    const prevVersion = viewCounter.current - 1;

    // Reset state so stale VIEW doesn't render
    setViewReady(false);
    setBinBoundaries([]);
    setCutpoints([]);
    setComputedDomain([]);

    const createView = async () => {
      // Build category SQL based on fill type
      let categorySQL: string;
      if (fillType === 'ordinal' && categoryDomain) {
        // Explicit domain → CASE WHEN for guaranteed index ordering
        const cases = categoryDomain
          .map(
            (val, i) =>
              `WHEN (${fillExpression}) = '${val.replace(/'/g, "''")}' THEN ${i}`,
          )
          .join('\n           ');
        categorySQL = `CASE ${cases} ELSE ${categoryDomain.length} END`;
      } else if (fillType === 'ordinal') {
        categorySQL = `DENSE_RANK() OVER (ORDER BY ${fillExpression}) - 1`;
      } else {
        // Continuous: query quantile boundaries for deterministic bins
        // This avoids NTILE's arbitrary tie-breaking which causes legend
        // selection to mismatch the visual coloring.
        const fractions = Array.from(
          { length: binCount - 1 },
          (_, i) => (i + 1) / binCount,
        );
        const quantileCols = fractions
          .map((f, i) => `QUANTILE_DISC(${fillExpression}, ${f}) AS q${i}`)
          .join(', ');

        const qResult = await coordinator.query(
          `SELECT ${quantileCols},
                  MIN(${fillExpression}) AS global_min,
                  MAX(${fillExpression}) AS global_max
           FROM ${table}`,
        );
        if (cancelled) return;

        // Parse and deduplicate quantile cutpoints
        const rawCuts: number[] = [];
        for (let i = 0; i < fractions.length; i++) {
          rawCuts.push((qResult as any).getChild(`q${i}`).get(0));
        }
        const uniqueCuts = [...new Set(rawCuts)].sort((a, b) => a - b);

        if (uniqueCuts.length === 0) {
          // All values identical → single bin
          categorySQL = '0';
        } else {
          const cases = uniqueCuts
            .map(
              (cut, i) =>
                `WHEN (${fillExpression}) <= ${cut} THEN ${i}`,
            )
            .join('\n           ');
          categorySQL = `CASE ${cases} ELSE ${uniqueCuts.length} END`;
        }

        setCutpoints(uniqueCuts);
      }

      if (cancelled) return;

      await coordinator.exec(
        `CREATE OR REPLACE VIEW ${vName} AS SELECT *,
           DENSE_RANK() OVER (ORDER BY cluster) - 1 AS cluster_idx,
           DENSE_RANK() OVER (ORDER BY sample) - 1 AS sample_idx,
           ${categorySQL} AS atlas_category
         FROM ${table}`,
      );

      if (cancelled) return;

      // Fetch domain or bin boundaries
      if (fillType === 'ordinal' && !categoryDomain) {
        const result = await coordinator.query(
          `SELECT DISTINCT ${fillExpression} AS val FROM ${vName} ORDER BY val`,
        );
        if (cancelled) return;
        const domain: string[] = [];
        for (let i = 0; i < (result as any).numRows; i++) {
          domain.push(String((result as any).getChild('val').get(i)));
        }
        setComputedDomain(domain);
      }

      if (fillType === 'continuous') {
        const result = await coordinator.query(
          `SELECT atlas_category AS bin,
                  MIN(${fillExpression}) AS min_val,
                  MAX(${fillExpression}) AS max_val
           FROM ${vName}
           GROUP BY atlas_category
           ORDER BY atlas_category`,
        );
        if (cancelled) return;
        const boundaries: BinBoundary[] = [];
        for (let i = 0; i < (result as any).numRows; i++) {
          boundaries.push({
            min: (result as any).getChild('min_val').get(i),
            max: (result as any).getChild('max_val').get(i),
          });
        }
        setBinBoundaries(boundaries);
      }

      // Drop previous view now that the new one is ready
      if (prevVersion > 0) {
        coordinator.exec(
          `DROP VIEW IF EXISTS ${table}_atlas_v${prevVersion}`,
        ).catch(() => {});
      }

      setActiveViewName(vName);
      setViewReady(true);
    };
    createView();

    return () => {
      cancelled = true;
      // Drop this view on unmount or when effect re-runs
      coordinator.exec(`DROP VIEW IF EXISTS ${vName}`).catch(() => {});
    };
  }, [isReady, table, coordinator, fillType, fillExpression, binCount, categoryDomain]);

  const embeddingSource = useMemo(() => ({}), []);
  const legendSource = useMemo(() => ({}), []);

  // Reset visual state when fill changes or external reset
  useEffect(() => {
    setRangeSelectionValue(undefined);
    setPinnedCategories([]);
    setSelectedPoints([]);
  }, [fillType, fillExpression, resetKey]);

  // Handle range selection → update $umapBrush + query selected points
  const handleRangeSelection = async (value: any) => {
    if (!value) {
      $umapBrush.update({
        source: embeddingSource,
        value: null,
        predicate: null,
      });
      setSelectedPoints([]);
      return;
    }

    let predicate;
    if (typeof value === 'object' && 'xMin' in value) {
      predicate = vg.and(
        vg.isBetween(vg.column('UMAP_1'), [value.xMin, value.xMax]),
        vg.isBetween(vg.column('UMAP_2'), [value.yMin, value.yMax]),
      );
    } else if (Array.isArray(value) && value.length >= 3) {
      const bounds = boundingRect(value);
      predicate = vg.and(
        vg.isBetween(vg.column('UMAP_1'), [bounds.xMin, bounds.xMax]),
        vg.isBetween(vg.column('UMAP_2'), [bounds.yMin, bounds.yMax]),
        pointInPolygonPredicate(
          vg.column('UMAP_1'),
          vg.column('UMAP_2'),
          value,
        ),
      );
    }

    if (predicate) {
      $umapBrush.update({ source: embeddingSource, value, predicate });

      if (showSelectionCircles) {
        try {
          const q = Query.from(activeViewName)
            .select({
              identifier: vg.column('cell_id'),
              x: vg.column('UMAP_1'),
              y: vg.column('UMAP_2'),
              category: vg.column('atlas_category'),
              text: vg.column('cluster'),
            })
            .where(predicate);
          const result = (await coordinator.query(q, {
            type: 'json',
          })) as any[];
          setSelectedPoints(result || []);
        } catch {
          setSelectedPoints([]);
        }
      }
    }
  };

  // Legend pin toggle → update $legendBrush
  const handleTogglePin = (categoryIdx: number) => {
    const isPinned = pinnedCategories.includes(categoryIdx);
    const next = isPinned
      ? pinnedCategories.filter((c) => c !== categoryIdx)
      : [...pinnedCategories, categoryIdx];
    setPinnedCategories(next);

    if (next.length === 0) {
      $legendBrush.update({
        source: legendSource,
        value: null,
        predicate: null,
      });
      return;
    }

    // Use sql`` for expression reference — works for both column names
    // and computed SQL expressions (e.g., gene coexpression)
    const exprRef = sql`${fillExpression}`;
    let predicate;

    if (fillType === 'ordinal') {
      const strValues = next.map((i) => effectiveDomain[i]);
      predicate =
        strValues.length === 1
          ? vg.eq(exprRef, vg.literal(strValues[0]))
          : isIn(
              exprRef,
              strValues.map((v) => vg.literal(v)),
            );
      $legendBrush.update({
        source: legendSource,
        value: strValues,
        predicate,
      });
    } else {
      // Continuous: use cutpoint boundaries for exact bin matching.
      // These match the CASE WHEN in the VIEW, so the predicate selects
      // exactly the same cells that embedding-atlas colors.
      const binPredicates = next.map((i) => {
        if (cutpoints.length === 0) {
          // Single bin (all values identical) — select all
          return vg.gte(
            exprRef,
            vg.literal(binBoundaries[0]?.min ?? 0),
          );
        } else if (i === 0) {
          return vg.lte(exprRef, vg.literal(cutpoints[0]));
        } else if (i >= cutpoints.length) {
          // Last bin: expr > last cutpoint
          return vg.and(
            vg.gte(exprRef, vg.literal(cutpoints[cutpoints.length - 1])),
            vg.not(vg.lte(exprRef, vg.literal(cutpoints[cutpoints.length - 1]))),
          );
        } else {
          return vg.and(
            vg.not(vg.lte(exprRef, vg.literal(cutpoints[i - 1]))),
            vg.lte(exprRef, vg.literal(cutpoints[i])),
          );
        }
      });

      predicate =
        binPredicates.length === 1
          ? binPredicates[0]
          : vg.or(...binPredicates);

      $legendBrush.update({
        source: legendSource,
        value: next.map((i) => binBoundaries[i]).filter(Boolean),
        predicate,
      });
    }
  };

  const formatBinValue = (value: number): string => {
    if (binBoundaries.length === 0) return '';
    const range =
      binBoundaries[binBoundaries.length - 1].max - binBoundaries[0].min;
    if (range < 0.1) return value.toFixed(3);
    if (range < 10) return value.toFixed(2);
    if (range < 100) return value.toFixed(1);
    return Math.round(value).toLocaleString();
  };

  if (!viewReady || !containerWidth) {
    return (
      <div ref={containerRef} style={{ width: '100%', minHeight: 100 }} />
    );
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <EmbeddingViewMosaic
        key={activeViewName}
        coordinator={coordinator}
        table={activeViewName}
        x='UMAP_1'
        y='UMAP_2'
        identifier='cell_id'
        text='cluster'
        category='atlas_category'
        categoryColors={categoryColors}
        additionalFields={{
          'Cell Type': 'cluster',
          Sample: 'sample',
          nFeature: 'nFeature_RNA',
          nUMI: 'nCount_RNA',
          'Percent MT': 'percent_mt',
        }}
        width={width}
        height={height}
        filter={$embeddingFilter}
        config={{ autoLabelEnabled: false }}
        selection={selectedPoints.length > 0 ? selectedPoints : null}
        rangeSelectionValue={rangeSelectionValue}
        onRangeSelection={(e: any) => {
          setRangeSelectionValue(e);
          handleRangeSelection(e);
        }}
      />

      {/* Interactive legend */}
      {legendPosition !== 'off' && (
        <div
          className='border px-2 py-1 rounded shadow-sm bg-white d-inline-block'
          style={{
            position: 'absolute',
            right: 10,
            ...(legendPosition === 'topright' && { top: 10 }),
            ...(legendPosition === 'bottomright' && { bottom: 10 }),
            maxHeight: '60%',
            overflowY: 'auto',
            zIndex: 10,
          }}
        >
          <div
            style={{
              fontSize: '0.65rem',
              fontWeight: 600,
              marginBottom: 2,
              opacity: 0.7,
            }}
          >
            {legendTitle}
          </div>
          {fillType === 'ordinal'
            ? effectiveDomain.map((cat, i) => {
                const anyPinned = pinnedCategories.length > 0;
                const isPinned = pinnedCategories.includes(i);
                return (
                  <div
                    key={cat}
                    className='d-flex align-items-center gap-1'
                    style={{
                      cursor: 'pointer',
                      padding: '1px 0',
                      opacity: !anyPinned || isPinned ? 1 : 0.3,
                    }}
                    onClick={() => handleTogglePin(i)}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 2,
                        backgroundColor: categoryColors[i],
                        display: 'inline-block',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontSize: '0.7rem', lineHeight: 1.2 }}>
                      {cat}
                    </span>
                  </div>
                );
              })
            : binBoundaries.map((bin, i) => {
                const anyPinned = pinnedCategories.length > 0;
                const isPinned = pinnedCategories.includes(i);
                return (
                  <div
                    key={i}
                    className='d-flex align-items-center gap-1'
                    style={{
                      cursor: 'pointer',
                      padding: '1px 0',
                      opacity: !anyPinned || isPinned ? 1 : 0.3,
                    }}
                    onClick={() => handleTogglePin(i)}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 2,
                        backgroundColor: categoryColors[i],
                        display: 'inline-block',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontSize: '0.65rem', lineHeight: 1.2 }}>
                      {formatBinValue(bin.min)} – {formatBinValue(bin.max)}
                    </span>
                  </div>
                );
              })}
        </div>
      )}
    </div>
  );
}
