import { getSupabase } from './supabase.js';
import { createSupabaseGuideStore } from './guide-repository.js';

// Application code uses this interface. A later database move replaces this composition/adapter.
const store = createSupabaseGuideStore(getSupabase);
export const {
    checkGuideStorage, getGuideRecord, getProcessedGuide, saveProcessedGuide,
    updateProcessedGuide, importProcessedGuide, listGuideRows,
    setProcessedGuidePublic, deleteProcessedGuide
} = store;