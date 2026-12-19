export { cn } from "cn"

/**
 * Joins class names, skipping falsy ones — no Tailwind conflict merging.
 * For our own components whose class lists never conflict (brand marks,
 * section shells): it keeps the `cn` engine (~10 KB gzipped) out of the main
 * bundle, which every visitor downloads before the intro's button. shadcn components
 * keep `cn`.
 */
export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ")
}
