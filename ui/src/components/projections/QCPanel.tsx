import { useEffect, useRef, useMemo } from 'react';
import * as vg from '@uwdata/vgplot';
import { tableau20 } from '../../utils';
import type { Coordinator, Selection, UmapCategoryConfig } from '../../types';

interface QCPanelProps {
  coordinator: Coordinator;
  table: string;
  isReady: boolean;
  samples: string[];
  containerWidth: number;
  $densityFilter: Selection;
  $nFeatureBrush: Selection;
  $nCountBrush: Selection;
  $percentMTBrush: Selection;
  $sampleBrush: Selection;
  umapCategories: Record<string, UmapCategoryConfig>;
  connectionType: string;
  connectionURL: string;
}

export function QCPanel({
  coordinator,
  table,
  isReady,
  samples,
  containerWidth,
  $densityFilter,
  $nFeatureBrush,
  $nCountBrush,
  $percentMTBrush,
  $sampleBrush,
  umapCategories,
  connectionType,
  connectionURL,
}: QCPanelProps) {
  const nFeatureRef = useRef<HTMLDivElement>(null);
  const nCountRef = useRef<HTMLDivElement>(null);
  const percentMTRef = useRef<HTMLDivElement>(null);
  const sampleLegendRef = useRef<HTMLDivElement>(null);

  const qcAPI = useMemo(
    () => vg.createAPIContext({ coordinator }),
    [coordinator],
  );

  const nFeatureValues =
    $nFeatureBrush.value &&
    Array.isArray($nFeatureBrush.value) &&
    $nFeatureBrush.value.length >= 2
      ? ($nFeatureBrush.value as [number, number])
      : null;

  const nCountValues =
    $nCountBrush.value &&
    Array.isArray($nCountBrush.value) &&
    $nCountBrush.value.length >= 2
      ? ($nCountBrush.value as [number, number])
      : null;

  const percentMTValues =
    $percentMTBrush.value &&
    Array.isArray($percentMTBrush.value) &&
    $percentMTBrush.value.length >= 2
      ? ($percentMTBrush.value as [number, number])
      : null;

  const plotQC = async () => {
    const nFeature = qcAPI.plot(
      qcAPI.densityY(qcAPI.from(table, { filterBy: $densityFilter }), {
        x: 'nFeature_RNA',
        fill: 'sample',
        opacity: 0.5,
        tip: false,
        normalize: 'max',
      }),
      qcAPI.name('nFeature'),
      qcAPI.colorRange(tableau20),
      qcAPI.colorDomain(samples),
      qcAPI.intervalX({ as: $nFeatureBrush }),
      qcAPI.xLabel(umapCategories.nFeature_RNA.title),
      qcAPI.yAxis(null),
      qcAPI.width(containerWidth),
      qcAPI.height(88),
    );

    const nCount = qcAPI.plot(
      qcAPI.densityY(qcAPI.from(table, { filterBy: $densityFilter }), {
        x: 'nCount_RNA',
        fill: 'sample',
        opacity: 0.44,
        tip: false,
        normalize: 'max',
      }),
      qcAPI.name('nCount'),
      qcAPI.colorRange(tableau20),
      qcAPI.colorDomain(samples),
      qcAPI.intervalX({ as: $nCountBrush }),
      qcAPI.xLabel(umapCategories.nCount_RNA.title),
      qcAPI.yAxis(null),
      qcAPI.width(containerWidth),
      qcAPI.height(88),
    );

    const percentMT = qcAPI.plot(
      qcAPI.densityY(qcAPI.from(table, { filterBy: $densityFilter }), {
        x: 'percent_mt',
        fill: 'sample',
        opacity: 0.44,
        tip: false,
        normalize: 'max',
      }),
      qcAPI.name('percentMT'),
      qcAPI.colorRange(tableau20),
      qcAPI.colorDomain(samples),
      qcAPI.intervalX({ as: $percentMTBrush }),
      qcAPI.xLabel(umapCategories.percent_mt.title),
      qcAPI.yAxis(null),
      qcAPI.width(containerWidth),
      qcAPI.height(88),
    );

    const sampleLegend = qcAPI.colorLegend({
      for: 'nFeature',
      as: $sampleBrush,
    });

    if (nFeatureRef.current) nFeatureRef.current.replaceChildren(nFeature);
    if (nCountRef.current) nCountRef.current.replaceChildren(nCount);
    if (percentMTRef.current) percentMTRef.current.replaceChildren(percentMT);
    if (sampleLegendRef.current) sampleLegendRef.current.replaceChildren(sampleLegend);
  };

  useEffect(() => {
    if (!isReady) return;
    plotQC();
    return () => {
      if (nFeatureRef.current) nFeatureRef.current.replaceChildren();
      if (nCountRef.current) nCountRef.current.replaceChildren();
      if (percentMTRef.current) percentMTRef.current.replaceChildren();
      if (sampleLegendRef.current) sampleLegendRef.current.replaceChildren();
    };
  }, [samples, isReady, connectionType, connectionURL, table]);

  return (
    <div className='card-body pt-1 px-0'>
      <div className='d-flex flex-row justify-content-center align-items-center border-bottom py-1'>
        <div className='d-flex flex-grow-1 justify-content-center' ref={sampleLegendRef}></div>
        <div className='me-3 text-center' style={{ width: '80px' }}>
          <p className='text-xs mb-0 fw-bold'>{umapCategories.sample.title}</p>
        </div>
      </div>
      <div className='d-flex flex-row justify-content-between align-items-center border-bottom py-2'>
        <div
          className='flex-grow-1'
          style={{ marginLeft: '-.75rem', marginRight: '2rem' }}
          ref={nFeatureRef}
        ></div>
        <div className='me-3 text-center' style={{ width: '80px' }}>
          <p className='text-xs mb-0 fw-medium'>{umapCategories.nFeature_RNA.title}</p>
          <p className='text-xs mb-0'>
            <strong>Min: </strong>
            {nFeatureValues ? nFeatureValues[0].toFixed(1) : '0'}
          </p>
          <p className='text-xs mb-0'>
            <strong>Max: </strong>
            {nFeatureValues ? nFeatureValues[1].toFixed(1) : 'Inf'}
          </p>
        </div>
      </div>
      <div className='d-flex flex-row justify-content-between align-items-center border-bottom py-2'>
        <div
          className='flex-grow-1'
          style={{ marginLeft: '-0.75rem', marginRight: '2rem' }}
          ref={nCountRef}
        ></div>
        <div className='me-3 text-center' style={{ width: '80px' }}>
          <p className='text-xs mb-0 fw-medium'>{umapCategories.nCount_RNA.title}</p>
          <p className='text-xs mb-0'>
            <strong>Min: </strong>
            {nCountValues ? nCountValues[0].toFixed(1) : '0'}
          </p>
          <p className='text-xs mb-0'>
            <strong>Max: </strong>
            {nCountValues ? nCountValues[1].toFixed(1) : 'Inf'}
          </p>
        </div>
      </div>
      <div className='d-flex flex-row justify-content-between align-items-center pt-2'>
        <div
          className='flex-grow-1'
          style={{ marginLeft: '-0.75rem', marginRight: '2rem' }}
          ref={percentMTRef}
        ></div>
        <div className='me-3 text-center' style={{ width: '80px' }}>
          <p className='text-xs mb-0 fw-medium'>{umapCategories.percent_mt.title}</p>
          <p className='text-xs mb-0'>
            <strong>Min: </strong>
            {percentMTValues ? percentMTValues[0].toFixed(1) : '0'}
          </p>
          <p className='text-xs mb-0'>
            <strong>Max: </strong>
            {percentMTValues ? percentMTValues[1].toFixed(1) : 'Inf'}
          </p>
        </div>
      </div>
    </div>
  );
}
