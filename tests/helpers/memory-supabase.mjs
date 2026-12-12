// A deterministic SDK boundary for offline storage behavior tests; no credentials or sockets.
// Tables: processed_guides (key id), guide_ratings (key guide_id + user_id) and the view guide_rating_summary,
// computed like the SQL view in supabase/migrations/20261127000100_create_guide_ratings.sql.
const KEYS = { processed_guides: ['id'], guide_ratings: ['guide_id', 'user_id'] };
const DEFAULTS = {
    processed_guides: () => ({ updated_at: new Date().toISOString() }),
    guide_ratings: () => ({ comment: '', product: null, company: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
};

function ratingSummary(ratings) {
    const by = new Map();
    for (const r of ratings.values()) (by.get(r.guide_id) ?? by.set(r.guide_id, []).get(r.guide_id)).push(r);
    return [...by].map(([guide_id, rs]) => ({
        guide_id,
        product: rs.map(r => r.product).filter(v => v != null).sort().at(-1) ?? null,
        company: rs.map(r => r.company).filter(v => v != null).sort().at(-1) ?? null,
        ratings: rs.length,
        average: Math.round(rs.reduce((n, r) => n + r.stars, 0) / rs.length * 100) / 100,
        five: rs.filter(r => r.stars === 5).length, four: rs.filter(r => r.stars === 4).length,
        three: rs.filter(r => r.stars === 3).length, two: rs.filter(r => r.stars === 2).length,
        one: rs.filter(r => r.stars === 1).length, comments: rs.filter(r => r.comment !== '').length,
        last_rated: rs.map(r => r.updated_at).sort().at(-1)
    }));
}

export function memorySupabase() {
    const tables = { processed_guides: new Map(), guide_ratings: new Map() };
    const state = { rows: tables.processed_guides, tables, fault: null, commitThenFail: false, requests: 0 };
    class Query {
        constructor(table) { this.table = table; this.filters = []; this.orders = []; this.action = 'read'; }
        key(row) { return KEYS[this.table].map(k => row[k]).join('\u0000'); }
        select(fields) { this.fields = fields; return this; }
        insert(value) { this.action = 'insert'; this.value = structuredClone(value); return this; }
        upsert(value) { this.action = 'upsert'; this.value = structuredClone(value); return this; }
        update(value) { this.action = 'update'; this.value = structuredClone(value); return this; }
        delete() { this.action = 'delete'; return this; }
        eq(key, value) { this.filters.push(r => r[key] === value); return this; }
        neq(key, value) { this.filters.push(r => r[key] !== value); return this; }
        in(key, values) { this.filters.push(r => values.includes(r[key])); return this; }
        is(key, value) { return this.eq(key, value); }
        order(key, options = {}) { this.orders.push([key, options.ascending !== false]); return this; }
        range(start, end) { this.window = [start, end + 1]; return this; }
        limit(n) { this.window = [0, n]; return this; }
        single() { this.one = true; return this; }
        maybeSingle() { this.one = true; return this; }
        abortSignal(signal) { if (!(signal instanceof AbortSignal)) throw new Error('Missing deadline'); return this; }
        then(resolve, reject) { return Promise.resolve().then(() => this.execute()).then(resolve, reject); }
        execute() {
            state.requests++;
            if (state.fault) throw state.fault;
            const view = this.table === 'guide_rating_summary';
            if (view && this.action !== 'read') throw new Error('The summary view is read only');
            const rows = view ? null : tables[this.table];
            let found = (view ? ratingSummary(tables.guide_ratings) : [...rows.values()]).filter(r => this.filters.every(f => f(r)));
            if (this.action === 'insert' || this.action === 'upsert') {
                const key = this.key(this.value), old = rows.get(key);
                if (this.action === 'insert' && old) return { data: null, error: { code: '23505' } };
                if (this.table === 'guide_ratings' && !(this.value.stars >= 1 && this.value.stars <= 5)) return { data: null, error: { code: '23514' } };
                // PostgREST upsert (merge-duplicates) changes only the columns it is sent
                const value = old ? { ...old, ...this.value } : { ...DEFAULTS[this.table](), ...this.value };
                rows.set(key, value); found = [value];
            } else if (this.action === 'update') {
                found = found.map(row => { const value = { ...row, ...this.value, updated_at: new Date().toISOString() };
                    rows.set(this.key(value), value); return value; });
            } else if (this.action === 'delete') {
                for (const row of found) rows.delete(this.key(row));
            }
            if (state.commitThenFail) { state.commitThenFail = false; throw new Error('Connection lost after commit'); }
            found.sort((a, b) => {
                for (const [key, ascending] of this.orders) {
                    if (a[key] < b[key]) return ascending ? -1 : 1;
                    if (a[key] > b[key]) return ascending ? 1 : -1;
                }
                return 0;
            });
            if (this.window) found = found.slice(...this.window);
            const fields = this.fields && this.fields !== '*' ? this.fields.split(',') : null;
            const data = found.map(row => fields ? Object.fromEntries(fields.map(k => [k, structuredClone(row[k])])) : structuredClone(row));
            return { data: this.one ? data[0] ?? null : data, error: null };
        }
    }
    state.client = { from(table) {
        if (!KEYS[table] && table !== 'guide_rating_summary') throw new Error(`Unexpected table ${table}`);
        return new Query(table);
    } };
    return state;
}
