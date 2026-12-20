import { kanjiStrokes, strokePath, type KanjiNumber } from "@/lib/kanji";

/** 一, 二 or 三 as brush strokes, in the text colour. Decorative: the reading beside it is text. */
export function Kanji({ n, className }: { n: KanjiNumber; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="currentColor" aria-hidden="true">
      {kanjiStrokes[n].map((stroke, i) => (
        <path key={i} d={strokePath(stroke)} />
      ))}
    </svg>
  );
}
