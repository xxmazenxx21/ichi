// 一 二 三, drawn as brush strokes. One description for both uses: the SVG beside each drink
// (src/components/brand/kanji.tsx) and the 3D strokes that become the drink (src/three/drinks/strokes.ts).
// Units: the character's square, 0..1, y down.

export type KanjiNumber = 1 | 2 | 3;

export type Stroke = {
  /** start and end of the centre line */
  from: readonly [number, number];
  to: readonly [number, number];
  /** how far its middle rises above the straight line */
  bow: number;
  /** full thickness where the brush presses hardest */
  weight: number;
};

/** in writing order: top to bottom */
export const kanjiStrokes: Record<KanjiNumber, readonly Stroke[]> = {
  1: [{ from: [0.05, 0.525], to: [0.95, 0.485], bow: 0.014, weight: 0.105 }],
  2: [
    { from: [0.2, 0.265], to: [0.79, 0.235], bow: 0.012, weight: 0.09 },
    { from: [0.04, 0.775], to: [0.96, 0.745], bow: 0.016, weight: 0.105 },
  ],
  3: [
    { from: [0.14, 0.195], to: [0.85, 0.165], bow: 0.01, weight: 0.085 },
    { from: [0.22, 0.49], to: [0.77, 0.465], bow: 0.012, weight: 0.08 },
    { from: [0.04, 0.82], to: [0.96, 0.79], bow: 0.016, weight: 0.1 },
  ],
};

/** how people say it */
export const kanjiReading: Record<KanjiNumber, string> = { 1: "ichi", 2: "ni", 3: "san" };

/** thickness along the stroke, 0..1: the brush presses, lifts through the middle, presses again */
function pressure(u: number): number {
  const ends = Math.min(1, u / 0.035) ** 0.5 * Math.min(1, (1 - u) / 0.05) ** 0.5;
  const body = 0.6 + 0.4 * Math.abs(2 * u - 1) ** 2.2;
  return ends * body * (1 + 0.06 * Math.sin(u * 9 + 1));
}

/** a point of the stroke: u along it (0..1), v across it (-1 = top edge, 1 = bottom edge) */
export function strokePoint(stroke: Stroke, u: number, v: number): [number, number] {
  const { from, to, bow, weight } = stroke;
  const half = (weight / 2) * pressure(u);
  // the brush is held at an angle: both ends are cut slantwise
  const slant = v * half * 0.55;
  return [from[0] + (to[0] - from[0]) * u + slant, from[1] + (to[1] - from[1]) * u - bow * Math.sin(Math.PI * u) + v * half];
}

/** the stroke's outline as an SVG path */
export function strokePath(stroke: Stroke, size = 100, steps = 28): string {
  const points: string[] = [];
  const add = (u: number, v: number) => {
    const [x, y] = strokePoint(stroke, u, v);
    points.push(`${(x * size).toFixed(2)} ${(y * size).toFixed(2)}`);
  };
  // closer together at the ends, where the brush turns
  const along = (k: number) => 0.5 - 0.5 * Math.cos((Math.PI * k) / steps);
  for (let k = 0; k <= steps; k++) add(along(k), -1);
  for (let k = steps; k >= 0; k--) add(along(k), 1);
  return `M${points.join("L")}Z`;
}
