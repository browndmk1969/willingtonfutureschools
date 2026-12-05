// GET  /api/shortlist  -> the signed-in parent's saved shortlist
// PUT  /api/shortlist  -> replace it (body: { aspirational:[], realistic:[], backup:[] })
//
// Stored in Netlify Blobs, store "shortlists", one entry per parent keyed by
// their Identity user id. Only the parent's own token can read or write it.

import { getStore } from '@netlify/blobs';
import { json, requireUser, sameOrigin } from '../lib/auth.mjs';

const LISTS = ['aspirational', 'realistic', 'backup'];
const MAX_BYTES = 100_000;
const MAX_PER_LIST = 200;

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function clean(input) {
    const out = {};
    for (const key of LISTS) {
        const list = Array.isArray(input?.[key]) ? input[key] : [];
        out[key] = list.slice(0, MAX_PER_LIST)
            .filter((s) => s && typeof s === 'object' && typeof s.name === 'string' && s.name.trim())
            .map((s) => ({
                name: str(s.name, 200),
                url: str(s.url, 500),
                badges: Array.isArray(s.badges) ? s.badges.slice(0, 20).map((b) => str(b, 60)) : [],
                note: str(s.note, 4000),
                addedAt: str(s.addedAt, 40),
            }));
    }
    return out;
}

export default async (req) => {
    if (!sameOrigin(req)) return json({ error: 'Refused' }, 403);

    const user = await requireUser(req);
    if (!user) return json({ error: 'Please sign in again.' }, 401);

    const store = getStore({ name: 'shortlists', consistency: 'strong' });

    if (req.method === 'GET') {
        const saved = await store.get(user.id, { type: 'json' });
        return json({ shortlist: saved ? saved.shortlist : null, updatedAt: saved ? saved.updatedAt : null });
    }

    if (req.method === 'PUT') {
        const text = await req.text();
        if (text.length > MAX_BYTES) return json({ error: 'Shortlist is too large.' }, 413);
        let body;
        try { body = JSON.parse(text); } catch { return json({ error: 'Invalid data.' }, 400); }
        const record = { shortlist: clean(body), updatedAt: new Date().toISOString() };
        await store.setJSON(user.id, record);
        return json({ ok: true, updatedAt: record.updatedAt });
    }

    return json({ error: 'Method not allowed' }, 405);
};

export const config = { path: '/api/shortlist' };
