import { kanjiStrokes, strokePath, type KanjiNumber } from "@/lib/kanji";

/**
 * 四, for the menu's fourth shelf: a frame and two curved strokes, so it is drawn here by hand
 * (kanji.ts has only straight strokes, the ones the 3D turns into drinks). Same brush weight.
 */
const FOUR = [
  "M15 23.5C15.6 45 17.2 66 20.4 88",
  "M13.6 25.4C38 23 62 21.4 86.6 21C86 43 83.8 65 79.8 87.4",
  "M39.6 24.6C39.6 42 35.4 52.6 25.4 61.6",
  "M59 23.6C58.6 34 58.4 42 58.8 49.4C59.2 56.6 64 57.6 75.6 56.6",
  "M20.6 81.4C40.6 79.6 60 78.8 80.6 78.6",
];

/** 一, 二, 三 or 四 as brush strokes, in the text colour. Decorative: the words beside it say the same. */
export function Kanji({ n, className }: { n: KanjiNumber | 4; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="currentColor" aria-hidden="true">
      {n === 4 ? (
        <g fill="none" stroke="currentColor" strokeWidth="8.6">
          {FOUR.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      ) : (
        kanjiStrokes[n].map((stroke, i) => <path key={i} d={strokePath(stroke)} />)
      )}
    </svg>
  );
}
