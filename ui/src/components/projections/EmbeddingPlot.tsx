import { EmbeddingViewMosaic } from 'embedding-atlas/react';
import { useState, useEffect, useMemo, useRef } from 'react';
import * as vg from '@uwdata/vgplot';
import { isIn, Query } from '@uwdata/mosaic-sql';
import { tableau20 } from '../../utils';
import {
  pointInPolygonPredicate,
  boundingRect,
} from '../../utils/predicates';

interface EmbeddingPlotProps {
  coordinator: any;
  table: string;
  isReady: boolean;
  categoryColumn: string;
  categoryDomain: string[];
  $embeddingFilter: any;
  $umapBrush: any;
  $legendBrush: any;
  legendPosition: string;
  resetKey: number;
  showSelectionCircles?: boolean;
}

export function EmbeddingPlot({
  coordinator,
  table,
  isReady,
  categoryColumn,
  categoryDomain,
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
  const viewName = `${table}_atlas`;
  const categoryIdxCol = `${categoryColumn}_idx`;

  const [rangeSelectionValue, setRangeSelectionValue] = useState<any>(
    undefined,
  );
  const [pinnedCategories, setPinnedCategories] = useState<number[]>([]);
  const [selectedPoints, setSelectedPoints] = useState<any[]>([]);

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

  // Create VIEW with integer category columns
  useEffect(() => {
    if (!isReady) return;
    const createView = async () => {
      await coordinator.exec(
        `CREATE OR REPLACE VIEW ${viewName} AS
         SELECT *,
           DENSE_RANK() OVER (ORDER BY cluster) - 1 AS cluster_idx,
           DENSE_RANK() OVER (ORDER BY sample) - 1 AS sample_idx
         FROM ${table}`,
      );
      setViewReady(true);
    };
    createView();
  }, [isReady, table, coordinator]);

  const embeddingSource = useMemo(() => ({}), []);
  const legendSource = useMemo(() => ({}), []);

  // Category colors — cycle tableau20 if more categories than colors
  const categoryColors = useMemo(
    () => categoryDomain.map((_, i) => tableau20[i % tableau20.length]),
    [categoryDomain],
  );

  // Reset visual state when category changes or external reset
  useEffect(() => {
    setRangeSelectionValue(undefined);
    setPinnedCategories([]);
    setSelectedPoints([]);
  }, [categoryColumn, resetKey]);

  // Handle range selection (rectangle or lasso) → update $umapBrush + query selected points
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
      // Rectangle selection
      predicate = vg.and(
        vg.isBetween(vg.column('UMAP_1'), [value.xMin, value.xMax]),
        vg.isBetween(vg.column('UMAP_2'), [value.yMin, value.yMax]),
      );
    } else if (Array.isArray(value) && value.length >= 3) {
      // Polygon/lasso selection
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

      // Query matching points for selection circles
      if (showSelectionCircles) {
        try {
          const q = Query.from(viewName)
            .select({
              identifier: vg.column('cell_id'),
              x: vg.column('UMAP_1'),
              y: vg.column('UMAP_2'),
              category: vg.column(categoryIdxCol),
              text: vg.column(categoryColumn),
            })
            .where(predicate);
          const result = (await coordinator.query(q, {
            type: 'json',
          })) as any[];
          setSelectedPoints(result || []);
        } catch {
          // Fall back: circles won't show but cross-filter still works
          setSelectedPoints([]);
        }
      }
    }
  };

  // Legend pin toggle → update $legendBrush which feeds into $embeddingFilter
  // (and $allFilter for downstream vgplot panels)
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
    } else {
      const strValues = next.map((i) => categoryDomain[i]);
      const predicate =
        strValues.length === 1
          ? vg.eq(vg.column(categoryColumn), vg.literal(strValues[0]))
          : isIn(
              vg.column(categoryColumn),
              strValues.map((v) => vg.literal(v)),
            );
      $legendBrush.update({
        source: legendSource,
        value: strValues,
        predicate,
      });
    }
  };

  if (!viewReady || !containerWidth) {
    return <div ref={containerRef} style={{ width: '100%', minHeight: 100 }} />;
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <EmbeddingViewMosaic
        coordinator={coordinator}
        table={viewName}
        x='UMAP_1'
        y='UMAP_2'
        identifier='cell_id'
        text={categoryColumn}
        category={categoryIdxCol}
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
          {categoryDomain.map((cat, i) => {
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
          })}
        </div>
      )}
    </div>
  );
}
