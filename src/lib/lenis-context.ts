import type Lenis from "lenis";
import { createContext, useContext } from "react";

export const LenisContext = createContext<Lenis | null>(null);

/** the page's Lenis instance, or null under reduced motion (native scroll) */
export function useLenis(): Lenis | null {
  return useContext(LenisContext);
}
