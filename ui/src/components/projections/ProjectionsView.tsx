import { useState, useRef, useCallback } from 'react';
import { orbit } from 'ldrs';
import { useCoordinator } from '../../contexts/MosaicContext';

orbit.register();
import { useConfigStore } from '../../stores/config';
import { useSelections } from '../../hooks/useSelections';
import { useDatasetMetadata } from '../../hooks/useDatasetMetadata';
import { useContainerWidth } from '../../hooks/useContainerWidth';
import { CollapsibleCard } from './CollapsibleCard';
import { UmapPlot } from './UmapPlot';
import { QCPanel } from './QCPanel';
import { SaturationPanel } from './SaturationPanel';
import { ProportionsPanel } from './ProportionsPanel';
import { GeneStatsPanel } from './GeneStatsPanel';
import { BucketsPanel } from './BucketsPanel';

export function ProjectionsView() {
  const { table, connectionType, connectionURL } = useConfigStore();
  const { coordinator, isReady } = useCoordinator();
  const selections = useSelections();
  const metadata = useDatasetMetadata(coordinator, isReady, table);

  const plotColRef = useRef<HTMLDivElement>(null);
  const containerWidth = useContainerWidth(plotColRef);

  // Panel visibility
  const [showUMAP, setShowUMAP] = useState(true);
  const [showQCDist, setShowQCDist] = useState(true);
  const [showSaturation, setShowSaturation] = useState(false);
  const [showProportions, setShowProportions] = useState(false);
  const [showSettings, setShowSettings] = useState(true);
  const [showBuckets, setShowBuckets] = useState(true);

  // UMAP-specific state
  const [umapFill, setUmapFill] = useState('cluster');
  const [geneComparisonMode, setGeneComparisonMode] = useState('geometric');
  const [legendPosition, setLegendPosition] = useState('topright');

  // Wrap handleReset to also notify embedding-atlas of resets
  const [plotResetKey, setPlotResetKey] = useState(0);
  const handleResetAll = useCallback(() => {
    selections.handleReset();
    setPlotResetKey((k) => k + 1);
  }, [selections.handleReset]);

  const handleClickGeneRow = (gene: string) => {
    setUmapFill('gene');
    metadata.setGene(gene);
  };

  const umap = UmapPlot({
    coordinator,
    table,
    isReady,
    umapFill,
    setUmapFill,
    gene: metadata.gene,
    setGene: metadata.setGene,
    gene2: metadata.gene2,
    setGene2: metadata.setGene2,
    geneComparisonMode,
    setGeneComparisonMode,
    legendPosition,
    setLegendPosition,
    genes: metadata.genes,
    cellTypes: metadata.cellTypes,
    samples: metadata.samples,
    clusterCount: metadata.clusterCount,
    containerWidth,
    $allFilter: selections.$allFilter,
    $embeddingFilter: selections.$embeddingFilter,
    $umapBrush: selections.$umapBrush,
    $legendBrush: selections.$legendBrush,
    handleReset: handleResetAll,
    plotResetKey,
    connectionType,
    connectionURL,
  });

  if (!isReady) {
    return (
      <div className='d-flex justify-content-center align-items-center py-5'>
        <l-orbit size='28' speed='1.5' color='#6c757d'></l-orbit>
      </div>
    );
  }

  return (
    <div className='row'>
      <div className='col-9 ps-0 pe-3'>
        {/* UMAP */}
        <CollapsibleCard
          title='UMAP'
          id='UMAP'
          show={showUMAP}
          onToggle={() => setShowUMAP(!showUMAP)}
          defaultOpen
        >
          {umap.render(showUMAP)}
        </CollapsibleCard>

        {/* QC Distributions */}
        <CollapsibleCard
          title='Normalized Sample QC Distributions'
          id='QCDist'
          show={showQCDist}
          onToggle={() => {
            if (showQCDist) selections.handleReset();
            setShowQCDist(!showQCDist);
          }}
          defaultOpen
        >
          {showQCDist && (
            <QCPanel
              coordinator={coordinator}
              table={table}
              isReady={isReady}
              samples={metadata.samples}
              containerWidth={containerWidth}
              $densityFilter={selections.$densityFilter}
              $nFeatureBrush={selections.$nFeatureBrush}
              $nCountBrush={selections.$nCountBrush}
              $percentMTBrush={selections.$percentMTBrush}
              $sampleBrush={selections.$sampleBrush}
              umapCategories={umap.umapCategories}
              connectionType={connectionType}
              connectionURL={connectionURL}
            />
          )}
        </CollapsibleCard>

        {/* Saturation */}
        <CollapsibleCard
          title='Saturation Curves'
          id='Saturation'
          show={showSaturation}
          onToggle={() => {
            if (showSaturation) selections.handleReset();
            setShowSaturation(!showSaturation);
          }}
        >
          {showSaturation && (
            <SaturationPanel
              coordinator={coordinator}
              table={table}
              isReady={isReady}
              samples={metadata.samples}
              containerWidth={containerWidth}
              $saturationFilter={selections.$saturationFilter}
              $featureCurveBrush={selections.$featureCurveBrush}
              $featureUMICurveBrush={selections.$featureUMICurveBrush}
              $sampleBrush={selections.$sampleBrush}
              umapCategories={umap.umapCategories}
              connectionType={connectionType}
              connectionURL={connectionURL}
            />
          )}
        </CollapsibleCard>

        {/* Proportions */}
        <CollapsibleCard
          title='Cell Type Counts'
          id='Proportions'
          show={showProportions}
          onToggle={() => {
            if (showProportions) selections.handleReset();
            setShowProportions(!showProportions);
          }}
        >
          {showProportions && (
            <ProportionsPanel
              coordinator={coordinator}
              table={table}
              isReady={isReady}
              samples={metadata.samples}
              cellTypes={metadata.cellTypes}
              containerWidth={containerWidth}
              $allFilter={selections.$allFilter}
              connectionType={connectionType}
              connectionURL={connectionURL}
            />
          )}
        </CollapsibleCard>

        {/* Hidden width-measuring element */}
        <div className='card my-0 py-0' style={{ visibility: 'hidden' }}>
          <div className='card-body my-0 py-0' ref={plotColRef}></div>
        </div>
      </div>

      <div className='col-3 px-0'>
        {/* Settings */}
        <CollapsibleCard
          title='Settings'
          id='Settings'
          show={showSettings}
          onToggle={() => setShowSettings(!showSettings)}
          defaultOpen
        >
          <div className='card-body'>
            <button
              className='btn btn-danger btn-sm mb-3 w-100 fw-bold'
              onClick={handleResetAll}
            >
              Reset Plots
            </button>
            {umap.settingsUI}
          </div>
        </CollapsibleCard>

        {/* Saved Selections (Buckets) */}
        <CollapsibleCard
          title='Saved Selections'
          id='Buckets'
          show={showBuckets}
          onToggle={() => setShowBuckets(!showBuckets)}
          defaultOpen
        >
          <BucketsPanel
            coordinator={coordinator}
            table={table}
            $allFilter={selections.$allFilter}
            $bucketSelection={selections.$bucketSelection}
          />
        </CollapsibleCard>

        {/* Gene stats & counts */}
        <GeneStatsPanel
          coordinator={coordinator}
          table={table}
          genes={metadata.genes}
          cellTypes={metadata.cellTypes}
          samples={metadata.samples}
          $allFilter={selections.$allFilter}
          connectionType={connectionType}
          connectionURL={connectionURL}
          onClickGene={handleClickGeneRow}
        />
      </div>
    </div>
  );
}
