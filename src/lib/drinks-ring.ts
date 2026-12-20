import { drinksView, homeOf, placeOf } from "./drinks-plan";
import { gsap } from "./gsap";

// Turning the ring of signature drinks by hand: a swipe or a mouse drag, the arrow buttons, the arrow keys,
// or a tap on a cup at the side. It writes one number, drinksView.turn; the 3D and the names read it.
// A vertical swipe never comes here: the surface has `touch-action: pan-y`, so the browser keeps it.

/** px before a press is a drag, and not a tap on a cup */
const SLOP = 6;
/** a drag this long (in cups), or this fast (cups a second), brings the next cup */
const ENOUGH = 0.16;
const FLICK = 0.7;
/** it always lands on a cup, and never past it */
const LAND = { duration: 0.75, ease: "power3.out" } as const;

export type Ring = {
  /** −1 = the cup on the left comes to the front, 1 = the one on the right */
  step: (by: number) => void;
  /** this drink comes to the front */
  show: (index: number) => void;
  /** back to how it was before anyone touched it */
  reset: () => void;
  destroy: () => void;
};

type Options = {
  surface: HTMLElement;
  /** px from one cup to the next */
  reach: () => number;
  /** which drink is in front, or on its way there */
  onFront: (index: number) => void;
};

export function attachRing({ surface, reach, onFront }: Options): Ring {
  /** where it rests, or is on its way to: a whole number */
  let rest = 0;
  let press: { id: number; x: number; turn: number; dragging: boolean; lastX: number; lastAt: number; speed: number } | null = null;
  /** the click that ends a drag is not a tap */
  let dragged = false;

  const wide = () => drinksView.size?.wide ?? true;
  const tell = () => onFront((((homeOf(wide()) + rest) % 3) + 3) % 3);
  const land = () => {
    tell();
    // only its own tweens: the scrubbed timeline moves the same object
    gsap.killTweensOf(drinksView, "turn");
    gsap.to(drinksView, {
      turn: rest,
      ...LAND,
      onComplete: () => {
        // three turns are none: scrolling back up then never unwinds more than one place
        rest -= 3 * Math.round(rest / 3);
        drinksView.turn = rest;
      },
    });
  };
  const step = (by: number) => {
    rest += by;
    land();
  };

  const down = (event: PointerEvent) => {
    dragged = false;
    if (!event.isPrimary || event.button !== 0) return;
    press = { id: event.pointerId, x: event.clientX, turn: 0, dragging: false, lastX: event.clientX, lastAt: event.timeStamp, speed: 0 };
  };
  const move = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    if (!press.dragging) {
      if (Math.abs(event.clientX - press.x) < SLOP) return;
      press.dragging = true;
      dragged = true;
      // from where the finger is now: no jump by the slop
      press.x = event.clientX;
      gsap.killTweensOf(drinksView, "turn");
      press.turn = drinksView.turn;
      surface.setPointerCapture(press.id);
      surface.toggleAttribute("data-dragging", true);
    }
    const dt = event.timeStamp - press.lastAt;
    if (dt > 0) {
      const speed = ((press.lastX - event.clientX) / reach() / dt) * 1000;
      press.speed += (speed - press.speed) * 0.4;
      press.lastX = event.clientX;
      press.lastAt = event.timeStamp;
    }
    drinksView.turn = press.turn + (press.x - event.clientX) / reach();
  };
  const release = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    const { dragging, lastAt } = press;
    // held still before letting go: not a flick
    const speed = event.timeStamp - lastAt > 90 ? 0 : press.speed;
    press = null;
    if (!dragging) return;
    surface.removeAttribute("data-dragging");
    const moved = drinksView.turn - rest;
    if (event.type !== "pointercancel") {
      if (Math.abs(moved) > 1) rest = Math.round(drinksView.turn);
      else if (Math.abs(moved) > ENOUGH || (Math.abs(speed) > FLICK && speed * moved > 0)) rest += Math.sign(moved);
    }
    land();
  };
  const click = (event: MouseEvent) => {
    if (!dragged) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  };

  surface.addEventListener("pointerdown", down);
  surface.addEventListener("pointermove", move);
  surface.addEventListener("pointerup", release);
  surface.addEventListener("pointercancel", release);
  surface.addEventListener("click", click, true);
  tell();

  return {
    step,
    show: (index) => {
      const away = Math.round(placeOf(index, rest, wide()));
      if (away) step(away);
    },
    reset: () => {
      press = null;
      surface.removeAttribute("data-dragging");
      gsap.killTweensOf(drinksView, "turn");
      rest = 0;
      drinksView.turn = 0;
      tell();
    },
    destroy: () => {
      surface.removeEventListener("pointerdown", down);
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerup", release);
      surface.removeEventListener("pointercancel", release);
      surface.removeEventListener("click", click, true);
      gsap.killTweensOf(drinksView, "turn");
      drinksView.turn = 0;
    },
  };
}
