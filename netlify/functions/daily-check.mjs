// Reads one school each day. Supabase pauses free projects that nobody uses for a week,
// which could otherwise happen during the school holidays.
import { supabase } from '../lib/supabase.mjs';

export default async () => {
    const res = await supabase('/rest/v1/schools?select=id&limit=1');
    console.log('Supabase answered', res.status);
};

export const config = { schedule: '@daily' };
