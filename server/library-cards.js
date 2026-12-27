// The cards of the Manuals page. A card needs the whole guide (parts are counted from it), so a finished card is kept
// until its guide changes. Which guides are public, their titles and their change times are read fresh on every request.
export function createLibraryCards({ listGuideRows, getGuideRecord, makeCard }) {
  const kept = new Map(); // id -> { updated, card }

  /** Cards of the listed guides that are public: [{ row, entry, card }], in the order of the list. */
  return async function libraryCards(entries) {
    const rows = new Map((await listGuideRows({ isPublic: true })).map(r => [r.id, r]));
    for (const id of kept.keys()) if (!rows.has(id)) kept.delete(id);
    const found = await Promise.all(entries.map(async entry => {
      let row = rows.get(entry.id);
      if (!row) return null;
      let hit = kept.get(entry.id);
      if (!hit || hit.updated !== row.updated) {
        // all at the same time: one after another took two seconds for 36 guides
        row = await getGuideRecord(entry.id);
        if (!row || row.public !== 1) return null; // deleted or made private since the list was read
        hit = { updated: row.updated, card: makeCard(row.id, row.payload) };
        kept.set(entry.id, hit);
      }
      return { row, entry, card: hit.card };
    }));
    return found.filter(Boolean);
  };
}
