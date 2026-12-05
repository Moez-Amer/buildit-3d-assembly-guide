// A deterministic SDK boundary for offline storage behavior tests; no credentials or sockets.
export function memorySupabase() {
    const rows = new Map();
    const state = { rows, fault: null, commitThenFail: false, requests: 0 };
    class Query {
        constructor() { this.filters = []; this.orders = []; this.action = 'read'; }
        select(fields) { this.fields = fields; return this; }
        insert(value) { this.action = 'insert'; this.value = structuredClone(value); return this; }
        upsert(value) { this.action = 'upsert'; this.value = structuredClone(value); return this; }
        update(value) { this.action = 'update'; this.value = structuredClone(value); return this; }
        delete() { this.action = 'delete'; return this; }
        eq(key, value) { this.filters.push(r => r[key] === value); return this; }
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
            let found = [...rows.values()].filter(r => this.filters.every(f => f(r)));
            if (this.action === 'insert' || this.action === 'upsert') {
                if (this.action === 'insert' && rows.has(this.value.id)) return { data: null, error: { code: '23505' } };
                const value = { updated_at: new Date().toISOString(), ...this.value };
                rows.set(value.id, value); found = [value];
            } else if (this.action === 'update') {
                found = found.map(row => { const value = { ...row, ...this.value, updated_at: new Date().toISOString() };
                    rows.set(value.id, value); return value; });
            } else if (this.action === 'delete') {
                for (const row of found) rows.delete(row.id);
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
            const fields = this.fields?.split(',');
            const data = found.map(row => fields ? Object.fromEntries(fields.map(k => [k, structuredClone(row[k])])) : structuredClone(row));
            return { data: this.one ? data[0] ?? null : data, error: null };
        }
    }
    state.client = { from(table) { if (table !== 'processed_guides') throw new Error(`Unexpected table ${table}`); return new Query(); } };
    return state;
}