import { useEffect, useRef, useMemo } from 'react';
import * as vg from '@uwdata/vgplot';
import { tableau20 } from '../../utils';
import type { Coordinator, Selection, UmapCategoryConfig } from '../../types';

interface SaturationPanelProps {
  coordinator: Coordinator;
  table: string;
  isReady: boolean;
  samples: string[];
  containerWidth: number;
  $saturationFilter: Selection;
  $featureCurveBrush: Selection;
  $featureUMICurveBrush: Selection;
  $sampleBrush: Selection;
  umapCategories: Record<string, UmapCategoryConfig>;
  connectionType: string;
  connectionURL: string;
}

export function SaturationPanel({
  coordinator,
  table,
  isReady,
  samples,
  containerWidth,
  $saturationFilter,
  $featureCurveBrush,
  $featureUMICurveBrush,
  $sampleBrush,
  umapCategories,
  connectionType,
  connectionURL,
}: SaturationPanelProps) {
  const featureCurveRef = useRef<HTMLDivElement>(null);
  const featureUMICurveRef = useRef<HTMLDivElement>(null);
  const sampleSaturationLegendRef = useRef<HTMLDivElement>(null);

  const saturationAPI = useMemo(
    () => vg.createAPIContext({ coordinator }),
    [coordinator],
  );

  const plotSaturation = async () => {
    const featureCurve = saturationAPI.plot(
      saturationAPI.line(
        saturationAPI.from(table, { filterBy: $saturationFilter }),
        {
          x: saturationAPI.sql`ROW_NUMBER() OVER (ORDER BY nFeature_RNA)`,
          y: 'nFeature_RNA',
          stroke: 'gray',
          strokeWidth: 2.2,
          opacity: 0.44,
          tip: false,
        },
      ),
      saturationAPI.name('featureCurve'),
      saturationAPI.intervalY({ as: $featureCurveBrush }),
      saturationAPI.xLabel('Cell Count'),
      saturationAPI.yLabel(umapCategories.nFeature_RNA.title),
      saturationAPI.width(containerWidth),
      saturationAPI.height(255),
    );

    const featureUMICurve = saturationAPI.plot(
      saturationAPI.hexbin(
        saturationAPI.from(table, { filterBy: $saturationFilter }),
        {
          x: 'nCount_RNA',
          y: 'nFeature_RNA',
          binWidth: 7,
          fill: 'sample',
          opacity: 0.44,
          tip: false,
        },
      ),
      saturationAPI.name('featureUMICurve'),
      saturationAPI.colorRange(tableau20),
      saturationAPI.colorDomain(samples),
      saturationAPI.intervalXY({ as: $featureUMICurveBrush }),
      saturationAPI.xLabel(umapCategories.nCount_RNA.title),
      saturationAPI.yLabel(umapCategories.nFeature_RNA.title),
      saturationAPI.width(containerWidth),
      saturationAPI.height(255),
    );

    const sampleLegend = saturationAPI.colorLegend({
      for: 'featureUMICurve',
      as: $sampleBrush,
    });

    if (featureCurveRef.current) featureCurveRef.current.replaceChildren(featureCurve);
    if (featureUMICurveRef.current) featureUMICurveRef.current.replaceChildren(featureUMICurve);
    if (sampleSaturationLegendRef.current) sampleSaturationLegendRef.current.replaceChildren(sampleLegend);
  };

  useEffect(() => {
    if (!isReady) return;
    plotSaturation();
    return () => {
      if (featureCurveRef.current) featureCurveRef.current.replaceChildren();
      if (featureUMICurveRef.current) featureUMICurveRef.current.replaceChildren();
      if (sampleSaturationLegendRef.current) sampleSaturationLegendRef.current.replaceChildren();
    };
  }, [samples, isReady, connectionType, connectionURL, table]);

  return (
    <div className='card-body pt-1 px-0'>
      <div className='d-flex flex-row justify-content-center align-items-center border-bottom py-1'>
        <div className='d-flex flex-grow-1 justify-content-center' ref={sampleSaturationLegendRef}></div>
        <div className='me-3 text-center' style={{ width: '80px' }}>
          <p className='text-xs mb-0 fw-bold'>{umapCategories.sample.title}</p>
        </div>
      </div>
      <div className='px-3 py-3 border-bottom' ref={featureUMICurveRef}></div>
      <div className='px-3 pt-3' ref={featureCurveRef}></div>
    </div>
  );
}
