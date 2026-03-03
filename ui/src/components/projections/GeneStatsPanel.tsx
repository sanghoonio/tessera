import { useState, useEffect } from 'react';
import {
  fetchColumnCountsFilter,
  fetchExpressionRates,
  fetchExpressionMeans,
  fetchExpressionCVs,
  fetchExpressionFolds,
} from '../../clients';
import { CollapsibleCard } from './CollapsibleCard';

interface GeneStatsPanelProps {
  coordinator: any;
  table: string;
  genes: string[];
  cellTypes: string[];
  samples: string[];
  $allFilter: any;
  connectionType: string;
  connectionURL: string;
  onClickGene: (gene: string) => void;
}

export function GeneStatsPanel({
  coordinator,
  table,
  genes,
  cellTypes,
  samples,
  $allFilter,
  connectionType,
  connectionURL,
  onClickGene,
}: GeneStatsPanelProps) {
  const [showCellTypeCount, setShowCellTypeCount] = useState(true);
  const [showSampleCount, setShowSampleCount] = useState(true);
  const [showGeneExpr, setShowGeneExpr] = useState(false);
  const [showGeneMean, setShowGeneMean] = useState(false);
  const [showGeneCV, setShowGeneCV] = useState(false);
  const [showGeneFold, setShowGeneFold] = useState(false);

  const [geneExpressionRates, setGeneExpressionRates] = useState<
    { gene: string; exprRate: number }[]
  >([]);
  const [geneExpressionMeans, setGeneExpressionMeans] = useState<
    { gene: string; exprMean: number }[]
  >([]);
  const [geneExpressionCVs, setGeneExpressionCVs] = useState<
    { gene: string; cv: number }[]
  >([]);
  const [geneExpressionFolds, setGeneExpressionFolds] = useState<
    { gene: string; foldEnrichment: number }[]
  >([]);

  const [selectedCellTypeCounts, setSelectedCellTypeCounts] = useState({
    totalCells: 0,
    filteredCells: 0,
    cellCounts: {} as Record<string, number>,
  });
  const [selectedSampleCounts, setSelectedSampleCounts] = useState({
    totalCells: 0,
    filteredCells: 0,
    cellCounts: {} as Record<string, number>,
  });

  // Cell type counts
  useEffect(() => {
    if (!showCellTypeCount) return;
    const client = fetchColumnCountsFilter(
      coordinator, table, $allFilter, 'cluster', cellTypes, setSelectedCellTypeCounts,
    );
    return () => client.destroy();
  }, [cellTypes, showCellTypeCount, connectionType, connectionURL, table]);

  // Sample counts
  useEffect(() => {
    if (!showSampleCount) return;
    const client = fetchColumnCountsFilter(
      coordinator, table, $allFilter, 'sample', samples, setSelectedSampleCounts,
    );
    return () => client.destroy();
  }, [samples, showSampleCount, connectionType, connectionURL, table]);

  // Gene expression rates
  useEffect(() => {
    if (!showGeneExpr || genes.length === 0 || !coordinator) return;
    const geneClient = fetchExpressionRates(coordinator, table, $allFilter, setGeneExpressionRates);
    return () => { geneClient.destroy(); };
  }, [genes, showGeneExpr, connectionType, connectionURL, table]);

  // Gene expression means
  useEffect(() => {
    if (!showGeneMean || genes.length === 0 || !coordinator) return;
    const geneClient = fetchExpressionMeans(coordinator, table, $allFilter, setGeneExpressionMeans);
    return () => { geneClient.destroy(); };
  }, [genes, showGeneMean, connectionType, connectionURL, table]);

  // Gene CVs
  useEffect(() => {
    if (!showGeneCV || genes.length === 0 || !coordinator) return;
    const geneClient = fetchExpressionCVs(coordinator, table, $allFilter, setGeneExpressionCVs);
    return () => { geneClient.destroy(); };
  }, [genes, showGeneCV, connectionType, connectionURL, table]);

  // Gene folds
  useEffect(() => {
    if (!showGeneFold || genes.length === 0 || !coordinator) return;
    const geneClient = fetchExpressionFolds(coordinator, table, $allFilter, setGeneExpressionFolds);
    return () => { geneClient.destroy(); };
  }, [genes, showGeneFold, connectionType, connectionURL, table]);

  return (
    <>
      <CollapsibleCard
        title='Cell Type Counts'
        id='CellTypeCount'
        show={showCellTypeCount}
        onToggle={() => setShowCellTypeCount(!showCellTypeCount)}
        defaultOpen
      >
        <div className='card-body p-0'>
          <table className='table table-striped table-rounded text-xs'>
            <thead>
              <tr><th>Cell Type</th><th>Selected Count</th></tr>
            </thead>
            <tbody>
              <tr>
                <td className='fst-italic fw-medium'>Total</td>
                <td className='fst-italic fw-medium'>{selectedCellTypeCounts.filteredCells}</td>
              </tr>
              {Object.entries(selectedCellTypeCounts.cellCounts).map(([cluster, count], index) => (
                <tr key={index}><td>{cluster}</td><td>{String(count)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        title='Sample Counts'
        id='SampleCount'
        show={showSampleCount}
        onToggle={() => setShowSampleCount(!showSampleCount)}
        defaultOpen
      >
        <div className='card-body p-0'>
          <table className='table table-striped table-rounded text-xs'>
            <thead>
              <tr><th>Sample</th><th>Selected Count</th></tr>
            </thead>
            <tbody>
              <tr>
                <td className='fst-italic fw-medium'>Total</td>
                <td className='fst-italic fw-medium'>{selectedSampleCounts.filteredCells}</td>
              </tr>
              {Object.entries(selectedSampleCounts.cellCounts).map(([sample, count], index) => (
                <tr key={index}><td>{sample}</td><td>{String(count)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleCard>

      <GeneTable
        title='Most Expressed Genes'
        id='GeneMean'
        show={showGeneMean}
        onToggle={() => setShowGeneMean(!showGeneMean)}
        data={geneExpressionMeans}
        valueKey='exprMean'
        valueLabel='Mean Expression'
        format={(v) => v.toFixed(2)}
        onClickGene={onClickGene}
      />

      <GeneTable
        title='Most Frequent Genes'
        id='GeneExpr'
        show={showGeneExpr}
        onToggle={() => setShowGeneExpr(!showGeneExpr)}
        data={geneExpressionRates}
        valueKey='exprRate'
        valueLabel='Expression Rate'
        format={(v) => `${v.toFixed(2)}%`}
        onClickGene={onClickGene}
      />

      <GeneTable
        title='Most Variable Genes'
        id='GeneCV'
        show={showGeneCV}
        onToggle={() => setShowGeneCV(!showGeneCV)}
        data={geneExpressionCVs}
        valueKey='cv'
        valueLabel='Coefficient of Variation'
        format={(v) => v.toFixed(2)}
        onClickGene={onClickGene}
      />

      <GeneTable
        title='Most Unique Genes'
        id='GeneFold'
        show={showGeneFold}
        onToggle={() => setShowGeneFold(!showGeneFold)}
        data={geneExpressionFolds}
        valueKey='foldEnrichment'
        valueLabel='Fold Enrichment'
        format={(v) => `${v.toFixed(2)}x background`}
        onClickGene={onClickGene}
      />
    </>
  );
}

function GeneTable({
  title,
  id,
  show,
  onToggle,
  data,
  valueKey,
  valueLabel,
  format,
  onClickGene,
}: {
  title: string;
  id: string;
  show: boolean;
  onToggle: () => void;
  data: any[];
  valueKey: string;
  valueLabel: string;
  format: (v: number) => string;
  onClickGene: (gene: string) => void;
}) {
  return (
    <CollapsibleCard title={title} id={id} show={show} onToggle={onToggle}>
      <div className='card-body p-0'>
        <table className='table table-striped table-rounded table-hover text-xs'>
          <thead>
            <tr><th>Gene</th><th>{valueLabel}</th></tr>
          </thead>
          <tbody>
            {data.length > 0 ? (
              data.map((item, index) => (
                <tr
                  key={index}
                  className='cursor-pointer'
                  onClick={() => onClickGene(item.gene)}
                >
                  <td>{item.gene}</td>
                  <td>{format(item[valueKey])}</td>
                </tr>
              ))
            ) : (
              <tr className='cursor-pointer'>
                <td className='fst-italic fw-medium'>None</td>
                <td className='fst-italic fw-medium'>No Cells Selected</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </CollapsibleCard>
  );
}
