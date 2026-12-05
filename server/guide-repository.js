import { isDeepStrictEqual } from 'node:util';

const META = 'id,owner_id,product,step_count,created_at,is_public,title,article,updated_at';
const FULL = `${META},payload`;

export class GuideStorageError extends Error {
    constructor(cause) {
        super('Guide storage is unavailable. Please try again shortly.', { cause });
        this.name = 'GuideStorageError';
        this.code = 'guide_storage';
        this.status = 503;
    }
}

const notFound = () => Object.assign(new Error('Guide not found'), { status: 404 });
const conflict = () => Object.assign(new Error('This guide ID already contains different data.'), { status: 409 });
const validId = id => {
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw new TypeError('Invalid guide ID.');
    return id;
};
const fromRow = r => r && ({
    id: r.id, owner: r.owner_id, product: r.product, steps: r.step_count,
    created: r.created_at, public: r.is_public ? 1 : 0, title: r.title,
    article: r.article, updated: r.updated_at, ...(Object.hasOwn(r, 'payload') ? { payload: r.payload } : {})
});

function guideValues(guide) {
    validId(guide?.id);
    if (typeof guide.product !== 'string' || !Array.isArray(guide.steps) ||
        typeof guide.created !== 'string' || !Number.isFinite(Date.parse(guide.created))) {
        throw new TypeError('A guide needs product, steps and a valid created timestamp.');
    }
    return { id: guide.id, product: guide.product, step_count: guide.steps.length,
        created_at: new Date(guide.created).toISOString(), payload: JSON.parse(JSON.stringify(guide)) };
}

function metadataValues(metadata) {
    if (!metadata || !Object.hasOwn(metadata, 'ownerId') ||
        (metadata.ownerId !== null && (typeof metadata.ownerId !== 'string' || !metadata.ownerId)) ||
        typeof metadata.isPublic !== 'boolean') {
        throw new TypeError('Pass trusted ownerId (string or null) and isPublic explicitly.');
    }
    for (const key of ['title', 'article']) {
        if (metadata[key] != null && typeof metadata[key] !== 'string') throw new TypeError(`Invalid ${key}.`);
    }
    return { owner_id: metadata.ownerId, is_public: metadata.isPublic,
        title: metadata.title ?? null, article: metadata.article ?? null };
}

// The only module that knows the Supabase guide table and its column names.
export function createSupabaseGuideStore(getClient, { timeoutMs = 15000 } = {}) {
    function table() { return getClient().from('processed_guides'); }
    async function run(query) {
        try {
            const result = await query.abortSignal(AbortSignal.timeout(timeoutMs));
            if (result.error) throw result.error;
            return result.data;
        } catch (cause) { throw new GuideStorageError(cause); }
    }

    async function getGuideRecord(id) {
        return fromRow(await run(table().select(FULL).eq('id', validId(id)).maybeSingle()));
    }

    return Object.freeze({
        async checkGuideStorage() { await run(table().select(META).limit(1)); },
        getGuideRecord,
        async getProcessedGuide(id) { return (await getGuideRecord(id))?.payload ?? null; },

        // Insert once. A retry may acknowledge the same record, but never reset its publication or owner.
        async saveProcessedGuide(guide, metadata) {
            const values = { ...guideValues(guide), ...metadataValues(metadata) };
            try {
                return fromRow(await run(table().insert(values).select(FULL).single()));
            } catch (e) {
                if (e.cause?.code !== '23505') throw e;
                const existing = await getGuideRecord(guide.id);
                if (existing && existing.owner === values.owner_id &&
                    isDeepStrictEqual(existing.payload, values.payload)) return existing;
                throw conflict();
            }
        },

        // Editing content does not overwrite ownership, visibility, catalogue labels or creation time.
        async updateProcessedGuide(guide) {
            guideValues(guide);
            const existing = await getGuideRecord(guide.id);
            if (!existing) throw notFound();
            const payload = JSON.parse(JSON.stringify({ ...guide, created: existing.payload.created }));
            const row = await run(table().update({ product: payload.product,
                step_count: payload.steps.length, payload }).eq('id', guide.id).select(FULL).maybeSingle());
            if (!row) throw notFound();
            return fromRow(row);
        },

        // One-time cutover only: the offline importer supplies every field from trusted legacy state.
        async importProcessedGuide(guide, metadata) {
            return fromRow(await run(table().upsert({ ...guideValues(guide), ...metadataValues(metadata) },
                { onConflict: 'id' }).select(FULL).single()));
        },

        async listGuideRows({ ownerId, isPublic } = {}) {
            const rows = [];
            for (let offset = 0; ; offset += 500) {
                let query = table().select(META).order('created_at', { ascending: false }).order('id');
                if (ownerId !== undefined) query = ownerId === null ? query.is('owner_id', null) : query.eq('owner_id', ownerId);
                if (isPublic !== undefined) query = query.eq('is_public', isPublic);
                const batch = await run(query.range(offset, offset + 499));
                rows.push(...batch.map(fromRow));
                if (batch.length < 500) return rows;
            }
        },

        async setProcessedGuidePublic(id, isPublic, labels = {}) {
            if (typeof isPublic !== 'boolean') throw new TypeError('isPublic must be boolean.');
            const patch = { is_public: isPublic };
            for (const key of ['title', 'article']) if (Object.hasOwn(labels, key)) {
                if (labels[key] !== null && typeof labels[key] !== 'string') throw new TypeError(`Invalid ${key}.`);
                patch[key] = labels[key];
            }
            const row = await run(table().update(patch).eq('id', validId(id)).select(META).maybeSingle());
            if (!row) throw notFound();
            return fromRow(row);
        },

        async deleteProcessedGuide(id) {
            await run(table().delete().eq('id', validId(id)));
        }
    });
}