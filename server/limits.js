// How big one scan may be. Counted before any AI call, so a scan that is too big costs nothing.
// A scan has no spending limit: prices are not set, and a limit tied to example prices skipped the repair pass on
// normal manuals (removed 19 Dec 2026). Each scan's real cost is still saved in the guide's `cost`.

export const MAX_PAGES = 60; // per scan; the scan card stops at 60 too (web/src/scan.js)

// A page of a real manual takes 0.9k–3.1k tokens, the instructions included (kit sheets up to a 52-page chest of
// drawers). A page that takes more (small print, a catalogue, a text-heavy PDF) counts as more than one page, so a
// "32-page" upload that holds 80 pages' worth of content is refused like an 80-page manual.
export const TOKENS_PER_PAGE = 4000;

/** What a scan counts as: its pages, or more when the pages hold more than pages usually do. */
export const countedPages = (pages, tokens) => Math.max(pages, Math.ceil((tokens || 0) / TOKENS_PER_PAGE));
