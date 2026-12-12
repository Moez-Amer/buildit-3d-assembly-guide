// The only module that knows the Supabase rating table, its summary view and their column names.
const ID = /^[\w-]{1,64}$/;

export class RatingStorageError extends Error {
  constructor(cause) {
    super('Ratings are unavailable right now. Please try again shortly.', { cause });
    this.name = 'RatingStorageError';
    this.code = 'rating_storage';
    this.status = 503;
  }
}

const validId = (id, what = 'guide') => {
  if (typeof id !== 'string' || !ID.test(id)) throw new TypeError(`Invalid ${what} ID.`);
  return id;
};
const own = r => r && { stars: r.stars, comment: r.comment, updated: r.updated_at };
// PostgREST sends bigint counts and numeric averages as numbers or strings depending on size: always numbers here
const summary = r => ({ ratings: Number(r.ratings) || 0, average: r.average == null ? null : Number(r.average) });

export function createSupabaseRatingStore(getClient, { timeoutMs = 15000 } = {}) {
  const from = name => getClient().from(name);
  async function run(query) {
    try {
      const result = await query.abortSignal(AbortSignal.timeout(timeoutMs));
      if (result.error) throw result.error;
      return result.data;
    } catch (cause) { throw new RatingStorageError(cause); }
  }

  return Object.freeze({
    /** One person's rating of one guide, or null. */
    async ratingOf(guideId, userId) {
      return own(await run(from('guide_ratings').select('stars,comment,updated_at')
        .eq('guide_id', validId(guideId)).eq('user_id', validId(userId, 'user')).maybeSingle())) ?? null;
    },

    /** Saves or changes one person's rating; created_at is left out, so a change keeps the first save's time. */
    async saveRating({ guideId, userId, stars, comment = '', product = null, company = null }) {
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new TypeError('Stars must be 1 to 5.');
      if (typeof comment !== 'string' || comment.length > 500) throw new TypeError('Invalid comment.');
      const row = { guide_id: validId(guideId), user_id: validId(userId, 'user'), stars, comment,
        product, company, updated_at: new Date().toISOString() };
      return own(await run(from('guide_ratings').upsert(row, { onConflict: 'guide_id,user_id' })
        .select('stars,comment,updated_at').single()));
    },

    /** Count and average per guide, for the guides asked about: Map id → {ratings, average}; unrated guides get 0. */
    async ratingSummaries(guideIds) {
      const ids = [...new Set(guideIds)].filter(id => typeof id === 'string' && ID.test(id));
      const out = new Map(ids.map(id => [id, { ratings: 0, average: null }]));
      if (!ids.length) return out;
      for (const r of await run(from('guide_rating_summary').select('guide_id,ratings,average').in('guide_id', ids))) {
        out.set(r.guide_id, summary(r));
      }
      return out;
    },

    /** Every guide's summary with its star counts, most rated first (admins, scripts/ratings.mjs). */
    async allRatingSummaries() {
      return (await run(from('guide_rating_summary').select('*').order('ratings', { ascending: false })
        .order('average', { ascending: false }))).map(r => ({ ...r, ...summary(r),
        five: Number(r.five), four: Number(r.four), three: Number(r.three), two: Number(r.two), one: Number(r.one),
        comments: Number(r.comments) }));
    },

    /** The newest comments with their stars and guide; who wrote them is never selected. */
    async ratingComments(limit = 200) {
      return (await run(from('guide_ratings').select('guide_id,product,company,stars,comment,updated_at')
        .neq('comment', '').order('updated_at', { ascending: false }).limit(limit)))
        .map(({ updated_at, ...r }) => ({ ...r, updated: updated_at }));
    },

    /** Deletes the ratings of one guide ({ guideId }) or of one person ({ userId }). */
    async deleteRatings({ guideId, userId } = {}) {
      if (!!guideId === !!userId) throw new TypeError('Name a guide or a person.');
      const [column, value] = guideId ? ['guide_id', validId(guideId)] : ['user_id', validId(userId, 'user')];
      await run(from('guide_ratings').delete().eq(column, value));
    },

    /** One-time move from SQLite: keeps the original created/updated times (scripts/migrate-ratings.mjs). */
    async importRating(r) {
      await run(from('guide_ratings').upsert({ guide_id: validId(r.guide_id), user_id: validId(r.user_id, 'user'),
        stars: r.stars, comment: r.comment ?? '', product: r.product ?? null, company: r.company ?? null,
        created_at: r.created, updated_at: r.updated }, { onConflict: 'guide_id,user_id' }));
    }
  });
}
