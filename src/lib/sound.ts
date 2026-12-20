// Sound (cafe-motion §9) — not built yet. This is the hook for it.
//
// Sound is OFF by default. A tap or click that skips the intro calls
// startSoundIfChosen() synchronously, inside the user gesture, because
// browsers only let audio start from one. TODO(ichi): the intro now plays by
// itself, so when sound ships, the page's first tap must call it too. Then this function:
//   1. reads the visitor's saved choice (localStorage, inside try/catch)
//   2. if it is "on": lazy-loads Howler + the sprite and resumes/unlocks the
//      AudioContext right here, before returning (no await before the unlock)
// The sound toggle UI calls the same unlock when it is switched on.

/** call synchronously inside a click/tap handler; a no-op until sound exists */
export function startSoundIfChosen(): void {
  // intentionally empty: there is no sound and no toggle yet
}
