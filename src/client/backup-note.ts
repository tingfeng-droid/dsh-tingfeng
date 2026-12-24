import type { MnemonTranslate } from "./locales.ts"

/** Appended to the pack-import notice when the imported runtime hot memory merged or archived entries. */
export function runtimeArchiveNotice(t: MnemonTranslate, count: number | undefined): string {
  return count !== undefined && count > 0 ? " " + t("config.runtimeMergeArchived", { count }) : ""
}
