import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { Kanji } from "@/components/brand/kanji";
import { Wordmark } from "@/components/brand/wordmark";
import { categories, formatPrice, inCategory, type Category, type MenuItem } from "@/data/menu";
import { fastForward, opensElsewhere } from "@/lib/fast-forward";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { useLenis } from "@/lib/lenis-context";
import { ease } from "@/lib/motion-tokens";
import { useShelf } from "@/lib/use-shelf";
import { cx } from "@/lib/utils";

const shelfId = (category: Category) => `menu-${category}`;

/** every picture has the same canvas (scripts/menu-cutouts.py): the cup stands on its bottom edge */
const CUP = { width: 480, height: 800 } as const;
/** how wide a picture is shown: --cup in menu.css */
const cupSizes = (scale: number) =>
  [
    `(min-width: 75rem) calc(min((100vw - clamp(2rem, 4vw, 5rem)) / 4.55 * 0.92, 32svh, 20rem) * ${scale})`,
    `(min-width: 48rem) calc(min((100vw - 2rem) / 3.55 * 0.92, 32svh, 20rem) * ${scale})`,
    `calc(min((100vw - 1rem) / 2.5, 30svh) * ${scale})`,
  ].join(", ");

/**
 * 3 · the menu: ichi's shelves. One shelf per category, numbered 一 二 三 四, its cups in a single
 * row that scrolls sideways; so the section's height follows the number of categories, never of
 * drinks. Everything is on the shelf: the name and the price under each cup, no click, no hover.
 *
 * The same component is the whole of /menu (src/menu-page.tsx): `standalone` puts the wordmark in
 * the bar. Keep it free of three.js, and of anything that imports it.
 */
export function Menu({ standalone = false }: { standalone?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const lenis = useLenis();
  const { active, choose } = useActiveShelf(ref);
  const Heading = standalone ? "h1" : "h2";

  const open = (category: Category) => (event: MouseEvent) => {
    const shelf = document.getElementById(shelfId(category));
    if (!shelf || opensElsewhere(event)) return;
    event.preventDefault();
    choose(category);
    fastForward(lenis, shelf, 0.9);
    shelf.focus({ preventScroll: true });
  };

  return (
    <section ref={ref} id="menu" aria-labelledby="menu-heading" className={cx("menu", standalone && "menu-standalone")}>
      <div className="menu-bar">
        {standalone ? (
          <a href="/" className="menu-bar-start" aria-label="ichi, the home page">
            <Wordmark aria-hidden="true" />
          </a>
        ) : (
          // the header's wordmark takes this place once the bar sticks
          <span className="menu-bar-start menu-bar-name" aria-hidden="true">
            (menu)
          </span>
        )}
        <Chips active={active} open={open} />
      </div>
      <Heading id="menu-heading" tabIndex={-1} className={standalone ? "sr-only" : "menu-heading"}>
        {standalone ? "The ichi menu" : "Pick your session."}
      </Heading>
      {categories.map((category, i) => (
        <Shelf key={category.id} category={category} n={(i + 1) as 1 | 2 | 3 | 4} />
      ))}
    </section>
  );
}

/**
 * The shelf being read: the last one whose title has passed the upper third of the screen. A tapped
 * chip keeps its mark until the visitor scrolls by hand: the last shelves may not reach that line.
 */
function useActiveShelf(ref: React.RefObject<HTMLElement | null>) {
  const [active, setActive] = useState<Category>(categories[0].id);
  const chosen = useRef(false);

  useGSAP(
    () => {
      const menu = ref.current;
      if (!menu) return;
      const read = () => {
        if (chosen.current) return;
        const line = window.innerHeight * 0.36;
        const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
        const passed = categories.filter(({ id }) => {
          const shelf = document.getElementById(shelfId(id));
          return shelf && shelf.getBoundingClientRect().top <= line;
        });
        setActive((atEnd ? categories[categories.length - 1] : (passed[passed.length - 1] ?? categories[0])).id);
      };
      ScrollTrigger.create({ trigger: menu, start: "top bottom", end: "bottom top", onUpdate: read, onRefresh: read });
    },
    { scope: ref },
  );

  useEffect(() => {
    const release = () => (chosen.current = false);
    const options = { passive: true };
    window.addEventListener("wheel", release, options);
    window.addEventListener("touchmove", release, options);
    window.addEventListener("keydown", release);
    return () => {
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchmove", release);
      window.removeEventListener("keydown", release);
    };
  }, []);

  const choose = (category: Category) => {
    chosen.current = true;
    setActive(category);
  };
  return { active, choose };
}

function Chips({ active, open }: { active: Category; open: (category: Category) => (event: MouseEvent) => void }) {
  const ref = useRef<HTMLUListElement>(null);

  // the active chip stays in view in its own row
  useEffect(() => {
    const row = ref.current;
    const chip = row?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
    const box = row.getBoundingClientRect();
    const at = chip.getBoundingClientRect();
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: at.left + at.width / 2 - (box.left + box.width / 2), behavior: calm ? "instant" : "smooth" });
  }, [active]);

  return (
    <nav className="menu-chips" aria-label="Menu categories">
      <ul ref={ref} role="list">
        {categories.map(({ id, name }) => (
          <li key={id}>
            <a href={`#${shelfId(id)}`} className="menu-chip" aria-current={id === active ? "true" : undefined} onClick={open(id)}>
              {name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Shelf({ category: { id, name }, n }: { category: (typeof categories)[number]; n: 1 | 2 | 3 | 4 }) {
  const ref = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const items = inCategory(id);
  const { overflows, atStart, atEnd, page } = useShelf(rowRef);
  const titleId = `${shelfId(id)}-title`;
  useRise(ref, rowRef);

  return (
    <section ref={ref} id={shelfId(id)} tabIndex={-1} aria-labelledby={titleId} className="shelf">
      <div className="shelf-head">
        <Kanji n={n} className="shelf-kanji" />
        <h3 id={titleId} className="shelf-title">
          {name}
        </h3>
        <p className="shelf-count">
          {items.length} drinks{overflows ? <span aria-hidden="true"> →</span> : null}
        </p>
        {overflows ? (
          <div className="shelf-arrows">
            <ArrowButton label={`${name}: previous drinks`} direction={-1} disabled={atStart} onClick={() => page(-1)} />
            <ArrowButton label={`${name}: more drinks`} direction={1} disabled={atEnd} onClick={() => page(1)} />
          </div>
        ) : null}
      </div>
      {/* a scroller has to take the focus, or the keyboard could not move it */}
      <div ref={rowRef} className="shelf-row" data-overflows={overflows ? "" : undefined} role="region" aria-labelledby={titleId} tabIndex={0}>
        <ul role="list">
          {items.map((item) => (
            <Cup key={item.slug} item={item} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function Cup({ item }: { item: MenuItem }) {
  const src = `/assets/menu/${item.slug}`;
  return (
    <li className="cup" data-bestseller={item.bestseller ? "" : undefined}>
      <div className="cup-stand">
        {/* GSAP moves .cup-rise, CSS tilts the picture: one owner each */}
        <div className="cup-rise">
          <span className="cup-shadow" aria-hidden="true" />
          <img
            src={`${src}.webp`}
            srcSet={`${src}.webp 480w, ${src}@2x.webp 768w`}
            sizes={cupSizes(item.bestseller ? 1.2 : 1)}
            width={CUP.width}
            height={CUP.height}
            alt={`${item.name} in an ichi cup`}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        </div>
        {item.bestseller ? <p className="cup-tag">Bestseller</p> : null}
      </div>
      <p className="cup-name">{item.name}</p>
      <p className="cup-price">{formatPrice(item.price)}</p>
    </li>
  );
}

function ArrowButton({ label, direction, disabled, onClick }: { label: string; direction: 1 | -1; disabled: boolean; onClick: () => void }) {
  return (
    // aria-disabled, not disabled: the button keeps the keyboard's focus at the end of the row
    <button
      type="button"
      className="shelf-arrow"
      aria-label={label}
      aria-disabled={disabled}
      onClick={disabled ? undefined : onClick}
      style={{ "--way": direction } as CSSProperties}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

/** once, as a shelf comes into view: the cups one can see rise onto it, one after the other */
function useRise(ref: React.RefObject<HTMLElement | null>, rowRef: React.RefObject<HTMLElement | null>) {
  useGSAP(
    (_context, contextSafe) => {
      const row = rowRef.current;
      if (!row || !contextSafe || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const edge = row.getBoundingClientRect().right;
      const cups = gsap.utils.toArray<HTMLElement>(".cup-rise", row).filter((cup) => cup.getBoundingClientRect().left < edge);
      gsap.set(cups, { y: 34, opacity: 0 });
      const rise = contextSafe(() => {
        gsap.to(cups, { y: 0, opacity: 1, duration: 0.8, ease: ease.ui, stagger: 0.09, clearProps: "transform,opacity" });
      });
      ScrollTrigger.create({
        trigger: row,
        start: "top 82%",
        once: true,
        onEnter: () => {
          // the pictures are lazy: wait for them a moment, or an empty shelf would rise
          const pictures = cups.map((cup) => cup.querySelector("img")?.decode().catch(() => undefined));
          const late = new Promise((resolve) => setTimeout(resolve, 900));
          void Promise.race([Promise.all(pictures), late]).then(rise);
        },
      });
    },
    { scope: ref },
  );
}
