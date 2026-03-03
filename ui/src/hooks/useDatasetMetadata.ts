import { useState, useEffect } from 'react';
import {
  fetchGeneCols,
  fetchColumnValues,
  fetchColumnCounts,
} from '../clients';
import type { Coordinator } from '../types';

export function useDatasetMetadata(
  coordinator: Coordinator,
  isReady: boolean,
  table: string,
) {
  const [clusterCount, setClusterCount] = useState(0);
  const [cellTypes, setCellTypes] = useState<string[]>([]);
  const [samples, setSamples] = useState<string[]>([]);
  const [genes, setGenes] = useState<string[]>([]);
  const [gene, setGene] = useState('');
  const [gene2, setGene2] = useState<string[]>([]);

  useEffect(() => {
    if (!coordinator || !isReady) return;
    fetchColumnCounts(coordinator, table, 'pca_cluster').then((result) =>
      setClusterCount(result),
    );
    fetchColumnValues(coordinator, table, 'cluster').then((result) =>
      setCellTypes(result),
    );
    fetchColumnValues(coordinator, table, 'sample').then((result) =>
      setSamples(result),
    );
    fetchGeneCols(coordinator, table).then((result) => {
      if (result && result.length > 0) {
        setGene(result[0]);
        setGene2([result[0]]);
        setGenes(result);
      }
    });
  }, [coordinator, isReady, table]);

  return {
    clusterCount,
    cellTypes,
    samples,
    genes,
    gene,
    setGene,
    gene2,
    setGene2,
  };
}
