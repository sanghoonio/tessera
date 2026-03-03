import type { Coordinator, Selection, MosaicClient } from '@uwdata/mosaic-core';

export type { Coordinator, Selection, MosaicClient };

/** Row from the main cell metadata table. */
export interface CellMetadata {
  cell_id: string;
  cluster: string;
  sample: string;
  UMAP_1: number;
  UMAP_2: number;
  nFeature_RNA: number;
  nCount_RNA: number;
  percent_mt: number;
  phase: string;
  pca_cluster: string;
  pca_silhouette: number;
  cluster_silhouette: number;
  orig_ident: string;
}

/** Counts per category value (cell type or sample). */
export interface SelectionCounts {
  filteredCells: number;
  cellCounts: Record<string, number>;
}

/** Configuration for a single UMAP color fill option. */
export interface UmapCategoryConfig {
  title: string;
  legendTitle: string;
  fillValue: string | ReturnType<typeof import('@uwdata/vgplot').sql>;
  colorScale: string;
  colorRange: string[] | null;
  colorDomain: string[] | null;
  colorScheme: string | null;
  colorReverse: boolean | null;
}
