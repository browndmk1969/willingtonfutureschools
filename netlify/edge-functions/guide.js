// Fills the school listings into main.html from the Supabase "schools" table.
// If the database cannot be reached, the guide still works from the copy in
// netlify/data/schools-fallback.json.

import { supabase } from '../lib/supabase.mjs';
import { renderSchools } from '../lib/render-schools.mjs';
import fallback from '../data/schools-fallback.json' with { type: 'json' };

const KEEP_MS = 60_000;
let saved = null; // { rows, at }

async function schools() {
    if (saved && Date.now() - saved.at < KEEP_MS) return saved.rows;
    try {
        const res = await supabase('/rest/v1/schools?select=name,section,website,badges,search_words,scholarship_url,scholarship_badges,admissions_url', { timeout: 2500 });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows = await res.json();
        if (!Array.isArray(rows) || !rows.length) throw new Error('no schools returned');
        saved = { rows, at: Date.now() };
    } catch (err) {
        console.error('Schools not loaded from Supabase:', err.message);
        // Use the last good copy, and wait a minute before asking again.
        saved = { rows: saved ? saved.rows : fallback, at: Date.now() };
    }
    return saved.rows;
}

export default async (request, context) => {
    if (request.method !== 'GET') return;
    // Ask for the whole page: "not modified" would hide changes made in the database.
    request.headers.delete('if-none-match');
    request.headers.delete('if-modified-since');
    const [page, rows] = await Promise.all([context.next(), schools()]);
    if (!page.ok || !(page.headers.get('content-type') || '').includes('text/html')) return page;
    const headers = new Headers(page.headers);
    headers.delete('content-length');
    headers.delete('etag');
    headers.set('cache-control', 'no-cache');
    return new Response(renderSchools(await page.text(), rows), { status: page.status, headers });
};

export const config = { path: ['/main.html', '/main'] };
