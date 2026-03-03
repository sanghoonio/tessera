import * as vg from '@uwdata/vgplot';
import { add, sub, mul, mod } from '@uwdata/mosaic-sql';

export type Point = { x: number; y: number };
export type Rectangle = {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
};

/**
 * SQL point-in-polygon predicate for DuckDB using the ray-casting algorithm.
 * Ported from embedding-atlas/bedbase-ui's umap-utils.ts.
 */
export function pointInPolygonPredicate(
  x: any,
  y: any,
  polygon: Point[],
) {
  const parts: any[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const j = (i + 1) % polygon.length;
    const { x: x1, y: y1 } = polygon[i];
    const { x: x2, y: y2 } = polygon[j];
    const pred1 =
      y1 < y2
        ? vg.and(vg.lte(vg.literal(y1), y), vg.lt(y, vg.literal(y2)))
        : vg.and(vg.lte(vg.literal(y2), y), vg.lt(y, vg.literal(y1)));
    const pred2 = (y1 < y2 ? vg.lt : vg.gt)(
      sub(mul(vg.literal(x2 - x1), y), mul(vg.literal(y2 - y1), x)),
      vg.literal((x2 - x1) * y1 - (y2 - y1) * x1),
    );
    parts.push(vg.cast(vg.and(pred1, pred2), 'INT'));
  }
  const sum = parts.reduce((a, b) => add(a, b));
  return vg.eq(mod(sum, vg.literal(2)), vg.literal(1));
}

/** Compute bounding rectangle from a set of points */
export function boundingRect(points: Point[]): Rectangle {
  let xMin = Infinity,
    yMin = Infinity,
    xMax = -Infinity,
    yMax = -Infinity;
  for (const p of points) {
    if (p.x < xMin) xMin = p.x;
    if (p.x > xMax) xMax = p.x;
    if (p.y < yMin) yMin = p.y;
    if (p.y > yMax) yMax = p.y;
  }
  return { xMin, yMin, xMax, yMax };
}
