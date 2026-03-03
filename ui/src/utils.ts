import * as vg from '@uwdata/vgplot';
import type { UmapCategoryConfig } from './types';

export const tableau20 = [
  '#1f77b4',
  '#aec7e8',
  '#ff7f0e',
  '#ffbb78',
  '#2ca02c',
  '#98df8a',
  '#d62728',
  '#ff9896',
  '#9467bd',
  '#c5b0d5',
  '#8c564b',
  '#c49c94',
  '#e377c2',
  '#f7b6d3',
  '#7f7f7f',
  '#c7c7c7',
  '#bcbd22',
  '#dbdb8d',
  '#17becf',
  '#9edae5',
];
const transparentGray = 'rgba(204, 204, 204, 0.2)';
const transparentRed = 'rgba(255, 0, 0, 0.3)';
export const grayBlue = ['#f0f0f0', '#deebf7', '#9ecae1', '#3182bd', '#08519c'];

// 8-class reversed Spectral (ColorBrewer) — blue (low) → red (high)
export const spectralReversed8 = [
  '#3288bd', '#66c2a5', '#abdda4', '#e6f598',
  '#fee08b', '#fdae61', '#f46d43', '#d53e4f',
];

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Interpolate a color palette to exactly n evenly-spaced stops. */
export function interpolatePalette(colors: string[], n: number): string[] {
  if (n <= 0) return [];
  if (n === 1) return [colors[0]];
  if (colors.length >= n) return colors.slice(0, n);

  const result: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const pos = t * (colors.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(lo + 1, colors.length - 1);
    const frac = pos - lo;
    const [r1, g1, b1] = hexToRgb(colors[lo]);
    const [r2, g2, b2] = hexToRgb(colors[hi]);
    result.push(
      rgbToHex(
        Math.round(r1 + (r2 - r1) * frac),
        Math.round(g1 + (g2 - g1) * frac),
        Math.round(b1 + (b2 - b1) * frac),
      ),
    );
  }
  return result;
}

export const createUmapCategories = (
  gene: string,
  gene2: string[],
  geneComparisonMode: string,
  cellTypes: string[],
  samples: string[],
  clusterCount: number,
): Record<string, UmapCategoryConfig> => {
  const geneCol = 'gene_' + gene;
  const isGene2Array = Array.isArray(gene2);
  const gene2Cols = isGene2Array
    ? gene2.map((g) => `gene_${g}`)
    : [`gene_${gene2}`];
  const umapCategories = {
    cluster: {
      title: 'Cell Type',
      legendTitle: 'Cell Type',
      fillValue: 'cluster',
      colorScale: 'ordinal',
      colorRange: tableau20,
      colorDomain: cellTypes,
      colorScheme: null,
      colorReverse: null,
    },
    cluster_silhouette: {
      title: 'Cell Type Silhouette',
      legendTitle: 'Cell Type Silhouette',
      fillValue: 'cluster_silhouette',
      colorScale: 'linear',
      colorRange: null,
      colorDomain: null,
      colorScheme: 'spectral',
      colorReverse: true,
    },
    pca_cluster: {
      title: 'Seurat Cluster',
      legendTitle: 'Seurat Cluster',
      fillValue: 'pca_cluster',
      colorScale: 'ordinal',
      colorRange: tableau20,
      colorDomain: Array.from({ length: clusterCount }, (_, i) => i.toString()),
      // colorDomain: null,
      colorScheme: null,
      colorReverse: null,
    },
    pca_silhouette: {
      title: 'Seurat Cluster Silhouette',
      legendTitle: 'Seurat Cluster Silhouette',
      fillValue: 'pca_silhouette',
      colorScale: 'linear',
      colorRange: null,
      colorDomain: null,
      colorScheme: 'spectral',
      colorReverse: true,
    },
    sample: {
      title: 'Sample',
      legendTitle: 'Sample',
      fillValue: 'sample',
      colorScale: 'ordinal',
      colorRange: tableau20,
      colorDomain: samples,
      colorScheme: null,
      colorReverse: null,
    },
    orig_ident: {
      title: 'Source',
      legendTitle: 'Source',
      fillValue: 'orig_ident',
      colorScale: 'ordinal',
      colorRange: tableau20,
      colorDomain: null,
      colorScheme: null,
      colorReverse: null,
    },
    nFeature_RNA: {
      title: 'nFeature',
      legendTitle: 'nFeature',
      fillValue: 'nFeature_RNA',
      colorScale: 'linear',
      colorRange: null,
      colorDomain: null,
      colorScheme: 'spectral',
      colorReverse: true,
    },
    nCount_RNA: {
      title: 'nUMI',
      legendTitle: 'nUMI',
      fillValue: 'nCount_RNA',
      colorScale: 'linear',
      colorRange: null,
      colorDomain: null,
      colorScheme: 'spectral',
      colorReverse: true,
    },
    nFeature_nCount_RNA: {
      title: 'nFeature / nUMI',
      legendTitle: 'nFeature / nUMI',
      fillValue: 'nFeature_nCount_RNA',
      colorScale: 'linear',
      colorRange: null,
      colorDomain: null,
      colorScheme: 'spectral',
      colorReverse: true,
    },
    percent_mt: {
      title: 'Percent MT',
      legendTitle: 'Percent MT',
      fillValue: 'percent_mt',
      colorScale: 'linear',
      colorRange: null,
      colorDomain: null,
      colorScheme: 'spectral',
      colorReverse: true,
    },
    phase: {
      title: 'Cell Cycle Phase',
      legendTitle: 'Cell Cycle Phase',
      fillValue: 'phase',
      colorScale: 'ordinal',
      colorRange: tableau20,
      colorDomain: null,
      colorScheme: null,
      colorReverse: null,
    },
    gene: {
      title: 'Gene Expression',
      legendTitle: `${gene} Expression`,
      fillValue: geneCol,
      colorScale: 'linear',
      colorRange: grayBlue,
      colorDomain: null,
      colorScheme: null,
      colorReverse: null,
    },
    genes: {
      title: 'Gene Coexpression',
      legendTitle:
        geneComparisonMode === 'addition'
          ? `Total Expression`
          : geneComparisonMode === 'geometric'
            ? `Mean Expression`
            : `Log Fold Change`,
      fillValue: (() => {
        if (isGene2Array) {
          switch (geneComparisonMode) {
            case 'addition':
              return vg.sql`(${gene2Cols.join(' + ')}) / ${gene2Cols.length}`;
            case 'geometric':
              return vg.sql`POWER(${gene2Cols.map((col) => `(${col} + 1)`).join(' * ')}, 1.0/${gene2Cols.length}) - 1`;
            // case 'logfold':
            //   const avgLog = `(${gene2Cols.map(col => `LOG(${col} + 1)`).join(' + ')}) / ${gene2Cols.length}`;
            //   return vg.sql`(${avgLog}) - LOG(${geneCol} + 1)`;
            default:
              return geneCol;
          }
        } else {
          switch (geneComparisonMode) {
            case 'addition':
              return vg.sql`${geneCol} + ${gene2Cols[0]}`;
            case 'geometric':
              return vg.sql`SQRT(${geneCol} * ${gene2Cols[0]})`;
            case 'logfold':
              return vg.sql`LOG(${gene2Cols[0]} + 1) - LOG(${geneCol} + 1)`;
            case 'categorical':
              return gene === gene2
                ? vg.sql`CASE WHEN ${geneCol} > 0 THEN '${geneCol} Expressed' ELSE 'Not Expressed' END`
                : vg.sql`CASE 
                    WHEN ${geneCol} > 0 AND ${gene2Cols[0]} > 0 THEN 'Both Expressed'
                    WHEN ${geneCol} > 0 AND ${gene2Cols[0]} = 0 THEN '${gene} Expressed' 
                    WHEN ${geneCol} = 0 AND ${gene2Cols[0]} > 0 THEN '${gene2} Expressed'
                    ELSE 'Neither Expressed' END`;
            default:
              return geneCol;
          }
        }
      })(),
      colorScale: geneComparisonMode === 'categorical' ? 'ordinal' : 'linear',
      colorRange:
        geneComparisonMode === 'categorical'
          ? gene === gene2[0]
            ? ['#1f77b4', transparentGray]
            : ['#333333', '#1f77b4', '#ff7f0e', transparentGray]
          : geneComparisonMode === 'logfold'
            ? ['#313695', '#abd9e9', transparentGray, '#fee08b', '#d73027']
            : grayBlue,
      colorDomain:
        geneComparisonMode === 'categorical'
          ? gene === gene2[0]
            ? [`${gene} Expressed`, 'Not Expressed']
            : [
                'Both Expressed',
                `${gene} Expressed`,
                `${gene2} Expressed`,
                'Neither Expressed',
              ]
          : null,
      colorScheme: null,
      colorReverse: null,
    },
    excluded: {
      title: 'Filter Exclusion',
      legendTitle: 'Filter Exclusion',
      fillValue: vg.sql`'Included in Selection'`,
      colorScale: 'ordinal',
      colorRange: [transparentGray, transparentRed],
      colorDomain: ['Included in Selection', 'Excluded by Selection'],
      colorScheme: null,
      colorReverse: null,
    },
  };

  return umapCategories satisfies Record<string, UmapCategoryConfig>;
};

export const bootstrapSelectStyles = {
  control: (provided: any, state: any) => ({
    ...provided,
    minHeight: '29px', // Change from '31px' to 'auto'
    height: 'auto', // Change from '31px' to 'auto'
    // lineHeight: '27px',
    fontFamily: 'Nunito',
    fontWeight: 400,
    fontStyle: 'normal',
    fontSize: '0.875rem',
    borderColor: state.isFocused ? '#86b7fe' : '#dee2e6',
    borderRadius: '0.25rem',
    boxShadow: state.isFocused
      ? '0 0 0 0.25rem rgba(13, 110, 253, 0.25)'
      : 'none',
    '&:hover': {
      borderColor: state.isFocused ? '#86b7fe' : '#dee2e6',
    },
  }),
  valueContainer: (provided: any) => ({
    ...provided,
    minHeight: '29px', // Keep minimum height
    padding: '2px 6px', // Reduce padding
    flexWrap: 'wrap', // Ensure proper wrapping
  }),
  multiValue: (provided: any) => ({
    ...provided,
    fontSize: '0.75rem', // Smaller text for tags
    margin: '1px', // Reduce margin between tags
  }),
  multiValueLabel: (provided: any) => ({
    ...provided,
    padding: '2px 6px', // Smaller padding inside tags
    fontSize: '0.75rem',
  }),
  multiValueRemove: (provided: any) => ({
    ...provided,
    padding: '2px',
    ':hover': {
      backgroundColor: '#dc3545',
      color: 'white',
    },
  }),
  input: (provided: any) => ({
    ...provided,
    margin: '0px',
  }),
  indicatorSeparator: () => ({
    display: 'none',
  }),
  indicatorsContainer: (provided: any) => ({
    ...provided,
    height: '29px',
  }),
  clearIndicator: (provided: any) => ({
    ...provided,
    padding: '4px',
  }),
  dropdownIndicator: (provided: any) => ({
    ...provided,
    padding: '0.375rem 2.25rem 0.375rem 0.75rem',
    backgroundImage: `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e%3cpath fill='none' stroke='%23343a40' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='m2 5 6 6 6-6'/%3e%3c/svg%3e")`, // Bootstrap select arrow
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'right 0.75rem center',
    backgroundSize: '16px 12px',
    width: '16px',
    height: '16px',
    '& svg': {
      display: 'none', // Hide react-select's default arrow
    },
  }),
  menu: (provided: any) => ({
    ...provided,
    fontSize: '0.875rem',
    fontFamily: 'Nunito',
    fontWeight: 400,
    fontStyle: 'normal',
    zIndex: 999,
  }),
  option: (provided: any) => ({
    ...provided,
    fontSize: '0.875rem',
    padding: '0.25rem 0.5rem',
  }),
};
