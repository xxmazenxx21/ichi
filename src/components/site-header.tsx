import { useRef, type MouseEvent } from "react";

import { Wordmark } from "@/components/brand/wordmark";
import { fastForward, opensElsewhere, toMenu } from "@/lib/fast-forward";
import { ScrollTrigger, useGSAP } from "@/lib/gsap";
import { useLenis } from "@/lib/lenis-context";

/**
 * The fixed header: the wordmark goes back to the top, "Menu" fast-forwards to the menu.
 * The wordmark is white on its own maroon tag: invisible on maroon, readable on everything else.
 * Inside the menu its bar takes this row (the chips need the room), so only the wordmark stays.
 */
export function SiteHeader() {
  const ref = useRef<HTMLElement>(null);
  const lenis = useLenis();

  useGSAP(() => {
    const header = ref.current;
    if (!header) return;
    ScrollTrigger.create({
      trigger: "#menu",
      start: () => `top ${header.offsetHeight / 2}px`,
      end: () => `bottom ${header.offsetHeight / 2}px`,
      toggleClass: { targets: header, className: "in-menu" },
    });
  });

  const go = (action: () => void) => (event: MouseEvent) => {
    if (opensElsewhere(event)) return;
    event.preventDefault();
    action();
  };

  return (
    <header ref={ref} className="site-header">
      <a href="/" className="site-header-logo" aria-label="ichi, back to the top" onClick={go(() => fastForward(lenis, 0))}>
        <Wordmark aria-hidden="true" />
      </a>
      <a href="#menu" className="site-header-menu" onClick={go(() => toMenu(lenis))}>
        Menu
      </a>
    </header>
  );
}
