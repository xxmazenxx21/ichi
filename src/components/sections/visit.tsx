import { brandLines } from "@/data/site";
import { SectionPlaceholder } from "./section-placeholder";

/**
 * 6 · visit: hours, address, map and links, on the night background.
 * TODO(ichi): build the real scene, with the address, hours and links from the café (site.ts).
 */
export function Visit() {
  const [line, twist] = brandLines.visit;
  return (
    <SectionPlaceholder
      id="visit"
      name="(visit)"
      tone="night"
      title={line}
      copy={
        <>
          {twist} We’re in Mansoura. Address, hours and map: coming soon.
        </>
      }
    />
  );
}
