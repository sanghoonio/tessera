import { useRef, useCallback } from 'react';
import * as vg from '@uwdata/vgplot';

export function useSelections() {
  const $legendBrush = useRef(vg.Selection.crossfilter()).current;
  const $umapBrush = useRef(vg.Selection.intersect()).current;

  const $nFeatureBrush = useRef(vg.Selection.intersect()).current;
  const $nCountBrush = useRef(vg.Selection.intersect()).current;
  const $percentMTBrush = useRef(vg.Selection.intersect()).current;
  const $sampleBrush = useRef(vg.Selection.crossfilter()).current;

  const $featureCurveBrush = useRef(vg.Selection.intersect()).current;
  const $featureUMICurveBrush = useRef(vg.Selection.intersect()).current;

  const $bucketSelection = useRef(vg.Selection.intersect()).current;

  const $saturationFilter = useRef(
    vg.Selection.intersect({
      include: [
        $legendBrush,
        $umapBrush,
        $nFeatureBrush,
        $nCountBrush,
        $percentMTBrush,
        $sampleBrush,
        $bucketSelection,
      ],
    }),
  ).current;

  const $densityFilter = useRef(
    vg.Selection.intersect({
      include: [
        $legendBrush,
        $umapBrush,
        $featureCurveBrush,
        $featureUMICurveBrush,
        $sampleBrush,
        $bucketSelection,
      ],
    }),
  ).current;

  const $allFilter = useRef(
    vg.Selection.intersect({
      include: [
        $legendBrush,
        $umapBrush,
        $nFeatureBrush,
        $nCountBrush,
        $percentMTBrush,
        $featureCurveBrush,
        $featureUMICurveBrush,
        $sampleBrush,
        $bucketSelection,
      ],
    }),
  ).current;

  // Like $allFilter but without $umapBrush — used as the embedding-atlas
  // filter so the UMAP doesn't hide its own brush-selected cells.
  const $embeddingFilter = useRef(
    vg.Selection.intersect({
      include: [
        $legendBrush,
        $nFeatureBrush,
        $nCountBrush,
        $percentMTBrush,
        $featureCurveBrush,
        $featureUMICurveBrush,
        $sampleBrush,
        $bucketSelection,
      ],
    }),
  ).current;

  const handleReset = useCallback(() => {
    $legendBrush.reset();
    $umapBrush.reset();
    $nFeatureBrush.reset();
    $nCountBrush.reset();
    $percentMTBrush.reset();
    $sampleBrush.reset();
    $featureCurveBrush.reset();
    $featureUMICurveBrush.reset();
    $bucketSelection.reset();
  }, []);

  return {
    $legendBrush,
    $umapBrush,
    $nFeatureBrush,
    $nCountBrush,
    $percentMTBrush,
    $sampleBrush,
    $featureCurveBrush,
    $featureUMICurveBrush,
    $bucketSelection,
    $saturationFilter,
    $densityFilter,
    $allFilter,
    $embeddingFilter,
    handleReset,
  };
}
