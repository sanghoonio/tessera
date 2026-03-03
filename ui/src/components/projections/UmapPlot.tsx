import { useEffect, useRef, useMemo } from 'react';
import Select from 'react-select';
import { CustomSelect } from '../CustomSelect';
import * as vg from '@uwdata/vgplot';
import {
  createUmapCategories,
  bootstrapSelectStyles,
  tableau20,
  grayBlue,
  spectralReversed8,
} from '../../utils';
import toast from 'react-hot-toast';
import { EmbeddingPlot } from './EmbeddingPlot';
import type { Coordinator, Selection } from '../../types';

interface UmapPlotProps {
  coordinator: Coordinator;
  table: string;
  isReady: boolean;
  umapFill: string;
  setUmapFill: (fill: string) => void;
  gene: string;
  setGene: (gene: string) => void;
  gene2: string[];
  setGene2: (genes: string[]) => void;
  geneComparisonMode: string;
  setGeneComparisonMode: (mode: string) => void;
  legendPosition: string;
  setLegendPosition: (pos: string) => void;
  genes: string[];
  cellTypes: string[];
  samples: string[];
  clusterCount: number;
  containerWidth: number;
  $allFilter: Selection;
  $embeddingFilter: Selection;
  $umapBrush: Selection;
  $legendBrush: Selection;
  handleReset: () => void;
  plotResetKey: number;
  connectionType: string;
  connectionURL: string;
}

interface EmbeddingConfig {
  fillType: 'ordinal' | 'continuous';
  fillExpression: string;
  categoryDomain?: string[];
  colorPalette: string[];
  legendTitle: string;
}

export function UmapPlot({
  coordinator,
  table,
  isReady,
  umapFill,
  setUmapFill,
  gene,
  setGene,
  gene2,
  setGene2,
  geneComparisonMode,
  setGeneComparisonMode,
  legendPosition,
  setLegendPosition,
  genes,
  cellTypes,
  samples,
  clusterCount,
  containerWidth,
  $allFilter,
  $embeddingFilter,
  $umapBrush,
  $legendBrush,
  handleReset,
  plotResetKey,
  connectionType,
  connectionURL,
}: UmapPlotProps) {
  const umapRef = useRef<HTMLDivElement>(null);
  const umapLegendRef = useRef<HTMLDivElement>(null);

  const umapAPI = useMemo(
    () => vg.createAPIContext({ coordinator }),
    [coordinator],
  );

  const geneOptions = useMemo(
    () => genes.map((g) => ({ value: g, label: g })),
    [genes],
  );

  const umapCategories = useMemo(
    () =>
      createUmapCategories(gene, gene2, geneComparisonMode, cellTypes, samples, clusterCount),
    [gene, gene2, geneComparisonMode, cellTypes, samples],
  );

  const umapCategory = umapCategories[umapFill as keyof typeof umapCategories];

  // Use embedding-atlas for everything except `excluded` and `genes` categorical
  const isEmbeddingFill =
    umapFill !== 'excluded' &&
    !(umapFill === 'genes' && geneComparisonMode === 'categorical');

  // Compute embedding config for the current fill
  const embeddingConfig = useMemo((): EmbeddingConfig | null => {
    if (!isEmbeddingFill) return null;

    const geneCol = `gene_${gene}`;
    const gene2Cols = gene2.map((g) => `gene_${g}`);

    // Gene expression (single)
    if (umapFill === 'gene') {
      return {
        fillType: 'continuous',
        fillExpression: geneCol,
        colorPalette: grayBlue,
        legendTitle: `${gene} Expression`,
      };
    }

    // Gene coexpression (multi) — continuous modes only (categorical excluded above)
    if (umapFill === 'genes') {
      let expr: string;
      if (gene2Cols.length > 1) {
        if (geneComparisonMode === 'addition') {
          expr = `(${gene2Cols.join(' + ')}) / ${gene2Cols.length}`;
        } else {
          // geometric
          expr = `POWER(${gene2Cols.map((col) => `(${col} + 1)`).join(' * ')}, 1.0/${gene2Cols.length}) - 1`;
        }
      } else {
        if (geneComparisonMode === 'addition') {
          expr = `${geneCol} + ${gene2Cols[0]}`;
        } else if (geneComparisonMode === 'logfold') {
          expr = `LOG(${gene2Cols[0]} + 1) - LOG(${geneCol} + 1)`;
        } else {
          // geometric
          expr = `SQRT(${geneCol} * ${gene2Cols[0]})`;
        }
      }

      const legendTitle =
        geneComparisonMode === 'addition'
          ? 'Total Expression'
          : geneComparisonMode === 'geometric'
            ? 'Mean Expression'
            : 'Log Fold Change';

      return {
        fillType: 'continuous',
        fillExpression: expr,
        colorPalette:
          geneComparisonMode === 'logfold'
            ? ['#313695', '#abd9e9', '#f0f0f0', '#fee08b', '#d73027']
            : grayBlue,
        legendTitle,
      };
    }

    // Ordinal fills
    if (umapCategory.colorScale === 'ordinal') {
      return {
        fillType: 'ordinal',
        fillExpression: String(umapCategory.fillValue),
        categoryDomain: umapCategory.colorDomain || undefined,
        colorPalette: umapCategory.colorRange || tableau20,
        legendTitle: umapCategory.legendTitle,
      };
    }

    // Continuous fills (QC metrics, silhouette scores, etc.)
    return {
      fillType: 'continuous',
      fillExpression: String(umapCategory.fillValue),
      colorPalette: umapCategory.colorRange || spectralReversed8,
      legendTitle: umapCategory.legendTitle,
    };
  }, [
    isEmbeddingFill,
    umapFill,
    umapCategory,
    gene,
    gene2,
    geneComparisonMode,
  ]);

  // vgplot fallback — only for `excluded`
  const plotUMAP = async () => {
    if (isEmbeddingFill) return;
    const umapWidth = containerWidth;
    const umapHeight = (umapWidth * 11) / 16;

    const umapArgs = [
      umapAPI.dot(umapAPI.from(table, {}), {
        x: 'UMAP_1',
        y: 'UMAP_2',
        fill: umapCategory.fillValue,
        r: 1.3,
        opacity: 0.44,
        tip: {
          format: {
            x: false,
            y: false,
            fill: false,
            cell_id: false,
            'Cell Type:': true,
            'Sample:': true,
            [umapCategory.legendTitle + ':']: true,
          },
        },
        channels: {
          cell_id: 'cell_id',
          'Cell Type:': 'cluster',
          'Sample:': 'sample',
          [umapCategory.legendTitle + ':']: umapCategory.fillValue,
        },
      }),
      umapAPI.name('umap'),
      umapAPI.region({
        channels: ['cell_id'],
        as: $umapBrush,
        brush: { fill: 'none', stroke: '#888' },
      }),
      umapAPI.highlight({
        by: $allFilter,
        fill: 'red',
        fillOpacity: 0.3,
      }),
      umapAPI.xLabel('UMAP Dimension 1'),
      umapAPI.yLabel('UMAP Dimension 2'),
      umapAPI.width(umapWidth),
      umapAPI.height(umapHeight),
    ];

    const conditionalArgs = Object.entries({
      colorScale: umapCategory.colorScale,
      colorRange: umapCategory.colorRange,
      colorDomain: umapCategory.colorDomain,
      colorScheme: umapCategory.colorScheme,
      colorReverse: umapCategory.colorReverse,
    })
      .filter(([_, value]) => value !== undefined && value !== null)
      .map(([key, value]) => umapAPI[key](value));
    umapArgs.push(...conditionalArgs);
    const umap = umapAPI.plot(...umapArgs);

    const umapLegend = umapAPI.colorLegend({
      for: 'umap',
      channels: ['cell_id'],
      as: null,
      columns: 1,
      label: umapCategory.legendTitle || umapCategory.title,
    });

    if (umapRef.current) umapRef.current.replaceChildren(umap);
    if (umapLegendRef.current) umapLegendRef.current.replaceChildren(umapLegend);
  };

  useEffect(() => {
    if (!isReady) return;
    handleReset();

    if (isEmbeddingFill) {
      // Clear any leftover vgplot elements when switching to embedding mode
      if (umapRef.current) umapRef.current.replaceChildren();
      if (umapLegendRef.current) umapLegendRef.current.replaceChildren();
      return;
    }

    plotUMAP();
    return () => {
      if (umapRef.current) umapRef.current.replaceChildren();
      if (umapLegendRef.current) umapLegendRef.current.replaceChildren();
    };
  }, [
    umapFill,
    gene,
    gene2,
    containerWidth,
    geneComparisonMode,
    isReady,
    connectionType,
    connectionURL,
    table,
  ]);

  return {
    umapCategories,
    render: (showUMAP: boolean) =>
      isEmbeddingFill && showUMAP && embeddingConfig ? (
        <EmbeddingPlot
          coordinator={coordinator}
          table={table}
          isReady={isReady}
          fillType={embeddingConfig.fillType}
          fillExpression={embeddingConfig.fillExpression}
          categoryDomain={embeddingConfig.categoryDomain}
          colorPalette={embeddingConfig.colorPalette}
          legendTitle={embeddingConfig.legendTitle}
          $embeddingFilter={$embeddingFilter}
          $umapBrush={$umapBrush}
          $legendBrush={$legendBrush}
          legendPosition={legendPosition}
          resetKey={plotResetKey}
        />
      ) : (
        <div className='card-body'>
          <div ref={umapRef}></div>
          {showUMAP && (
            <div
              className={`border px-2 rounded shadow-sm bg-white pt-1 ${legendPosition === 'off' ? 'd-none' : 'd-inline-block'}`}
              ref={umapLegendRef}
              style={{
                position: 'absolute',
                right: 10,
                ...(legendPosition === 'topright' && { top: 45 }),
                ...(legendPosition === 'bottomright' && { bottom: 62 }),
              }}
            ></div>
          )}
        </div>
      ),
    settingsUI: (
      <>
        <p className='text-ss mb-0 fw-bold'>Fill</p>
        <select
          className='form-select form-select-sm'
          aria-label='umapFill'
          value={umapFill}
          onChange={(e) => setUmapFill(e.target.value)}
        >
          {Object.keys(umapCategories).map((key) => (
            <option key={key} value={key}>
              {umapCategories[key as keyof typeof umapCategories].title}
            </option>
          ))}
        </select>

        {umapFill === 'gene' && (
          <>
            <p className='text-ss mt-3 mb-0 fw-bold'>Gene</p>
            <Select
              options={geneOptions}
              value={{
                value: gene,
                label: gene.replace('gene_', ''),
              }}
              onChange={(selectedOption) =>
                setGene(selectedOption?.value || '')
              }
              isSearchable
              styles={bootstrapSelectStyles}
            />
          </>
        )}

        {umapFill === 'genes' && (
          <>
            <p className='text-ss mt-3 mb-0 fw-bold'>Gene Set</p>
            <CustomSelect
              options={geneOptions}
              isMulti
              value={gene2.map((g) => ({
                value: g,
                label: g.replace('gene_', ''),
              }))}
              onChange={(selectedOptions: any) =>
                setGene2(selectedOptions.map((option: any) => option.value))
              }
              isSearchable
              onPaste={(e: React.ClipboardEvent<HTMLInputElement>) => {
                e.preventDefault();
                const pastedItems = e.clipboardData
                  .getData('text')
                  .split(',')
                  .map((item) => item.trim())
                  .filter((item) => item.length > 0);
                const matchedItems = pastedItems
                  .filter((item) =>
                    geneOptions.some(
                      (geneOption) =>
                        geneOption.value === item.toUpperCase(),
                    ),
                  )
                  .map((item) => item.toUpperCase());
                if (matchedItems.length === 0) {
                  toast.error('No pasted genes are in the dataset.');
                }
                const newSelection = [
                  ...new Set([...gene2, ...matchedItems]),
                ];
                setGene2(newSelection);
              }}
              styles={bootstrapSelectStyles}
            />
            <p className='text-ss mt-3 mb-0 fw-bold'>Comparison Method</p>
            <select
              className='form-select form-select-sm'
              value={geneComparisonMode}
              onChange={(e) => setGeneComparisonMode(e.target.value)}
            >
              <option value='geometric'>Geometric Mean</option>
              <option value='addition'>Simple Addition</option>
            </select>
          </>
        )}

        <p className='text-ss mt-3 mb-0 fw-bold'>Legend Position</p>
        <select
          className='form-select form-select-sm'
          aria-label='legendPosition'
          value={legendPosition}
          onChange={(e) => setLegendPosition(e.target.value)}
        >
          <option value='topright'>Top Right</option>
          <option value='bottomright'>Bottom Right</option>
          <option value='off'>Hidden</option>
        </select>
      </>
    ),
  };
}
