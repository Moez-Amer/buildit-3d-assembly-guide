// Ratings live in Supabase (table guide_ratings, view guide_rating_summary; supabase/migrations/20261127000100_*):
// one row per person and guide, saving again changes it. Supabase is the record since 12 Dec 2026; the old SQLite
// ratings table is only read once by scripts/migrate-ratings.mjs. Every call is awaited: a failed write is reported.
import { createSupabaseRatingStore } from './rating-repository.js';
import { getSupabase } from './supabase.js';

const store = createSupabaseRatingStore(getSupabase);
export const { ratingOf, saveRating, ratingSummaries, allRatingSummaries, ratingComments, deleteRatings, importRating } = store;
