import { brandLines } from "@/data/site";
import { SectionPlaceholder } from "./section-placeholder";

/** 7 · footer finale. TODO(ichi): build the real scene. */
export function Footer() {
  return (
    <footer>
      <SectionPlaceholder
        id="footer"
        name="(the end)"
        tone="night"
        title={<span className="text-mustard">{brandLines.slogan}</span>}
        copy="That’s our time for today. Same time tomorrow?"
      />
    </footer>
  );
}
