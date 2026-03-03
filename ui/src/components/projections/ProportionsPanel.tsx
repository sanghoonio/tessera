import { useEffect, useRef, useMemo } from 'react';
import * as vg from '@uwdata/vgplot';
import { tableau20 } from '../../utils';
import type { Coordinator, Selection } from '../../types';

interface ProportionsPanelProps {
  coordinator: Coordinator;
  table: string;
  isReady: boolean;
  samples: string[];
  cellTypes: string[];
  containerWidth: number;
  $allFilter: Selection;
  connectionType: string;
  connectionURL: string;
}

export function ProportionsPanel({
  coordinator,
  table,
  isReady,
  samples,
  cellTypes,
  containerWidth,
  $allFilter,
  connectionType,
  connectionURL,
}: ProportionsPanelProps) {
  const stackedProportionsRef = useRef<HTMLDivElement>(null);
  const separateProportionsRef = useRef<HTMLDivElement>(null);

  const proportionAPI = useMemo(
    () => vg.createAPIContext({ coordinator }),
    [coordinator],
  );

  const plotProportions = async () => {
    const stackedProportions = proportionAPI.plot(
      proportionAPI.barX(proportionAPI.from(table, { filterBy: $allFilter }), {
        y: 'sample',
        x: proportionAPI.count(),
        fill: 'cluster',
        normalize: true,
        opacity: 0.5,
        tip: true,
      }),
      proportionAPI.name('stackedProportions'),
      proportionAPI.colorRange(tableau20),
      proportionAPI.colorDomain(cellTypes),
      proportionAPI.yLabel(''),
      proportionAPI.xLabel('Cell Count'),
      proportionAPI.width(containerWidth),
      proportionAPI.height(200),
      proportionAPI.marginLeft(80),
    );

    const separateProportions = proportionAPI.plot(
      proportionAPI.barX(proportionAPI.from(table, { filterBy: $allFilter }), {
        y: 'sample',
        fy: 'cluster',
        x: proportionAPI.count(),
        fill: 'sample',
        opacity: 0.5,
        tip: true,
      }),
      proportionAPI.name('separateProportions'),
      proportionAPI.colorRange(tableau20),
      proportionAPI.colorDomain(samples),
      proportionAPI.fyLabel(''),
      proportionAPI.xLabel('Cell Count'),
      proportionAPI.yAxis(null),
      proportionAPI.width(containerWidth),
      proportionAPI.height(300),
      proportionAPI.marginLeft(160),
    );

    if (stackedProportionsRef.current) stackedProportionsRef.current.replaceChildren(stackedProportions);
    if (separateProportionsRef.current) separateProportionsRef.current.replaceChildren(separateProportions);
  };

  useEffect(() => {
    if (!isReady) return;
    plotProportions();
    return () => {
      if (stackedProportionsRef.current) stackedProportionsRef.current.replaceChildren();
      if (separateProportionsRef.current) separateProportionsRef.current.replaceChildren();
    };
  }, [samples, isReady, connectionType, connectionURL, table]);

  return (
    <div className='card-body pt-1 px-0'>
      <div className='px-3 pb-3 border-bottom' ref={stackedProportionsRef}></div>
      <div className='px-3 pb-2 border-bottom' ref={separateProportionsRef}></div>
    </div>
  );
}
