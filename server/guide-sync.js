import { supabaseConfigured } from './supabase.js';

// Only existing rating copies use background writes. Guide operations are always awaited.
export function mirror(label, write) {
    if (!supabaseConfigured()) return;
    Promise.resolve().then(write).then(
        () => console.log(`supabase: ${label}`),
        e => console.warn(`supabase: ${label} failed: ${e.message}`)
    );
}