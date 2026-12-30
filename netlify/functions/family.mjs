// A family's shared shortlist.
//
// Each family has a private 16-character code. The code is all that is needed to open
// the list, and it is not tied to any name or email. It is kept on each device in a
// cookie, so parents enter it at most once.
//
//   GET    /api/family              the list this device is using, or { code: null }
//   POST   /api/family  {changes}   add, change or remove schools (starts a list if there is none)
//   DELETE /api/family              delete the list for the whole family
//   POST   /api/family/join {code}  use another list on this device
//   POST   /api/family/forget       stop using the list on this device

import { supabase } from '../lib/supabase.mjs';

const COOKIE = 'wfs_family';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, which are easy to misread
const CODE = /^[0-9A-HJKMNP-TV-Z]{16}$/;
const YEAR = 400 * 86400; // the longest browsers allow

const cookie = (value, age) => `${COOKIE}=${value}; Path=/api/family; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;

function json(body, status = 200, setCookie) {
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
    if (setCookie) headers['set-cookie'] = setCookie;
    return new Response(JSON.stringify(body), { status, headers });
}

const opened = (code, lists) => json({ code, lists }, 200, cookie(code, YEAR));
const unknown = () => json({ code: null }, 200, cookie('', 0));

function newCode() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHABET[b & 31]).join('');
}

function tidyCode(value) {
    const code = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
    return CODE.test(code) ? code : null;
}

function readCookie(req) {
    const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)wfs_family=([^;]*)/);
    return m && CODE.test(m[1]) ? m[1] : null;
}

// Refuse requests that a different website tried to make on a parent's behalf.
function sameOrigin(req) {
    const origin = req.headers.get('origin');
    return origin ? origin === new URL(req.url).origin : req.method === 'GET';
}

async function rpc(name, body) {
    const res = await supabase(`/rest/v1/rpc/${name}`, { method: 'POST', body });
    if (res.ok) return res.json();
    const err = await res.json().catch(() => ({}));
    console.error(name, res.status, err.code, err.message);
    // Class 22 and 23 codes mean the list itself was refused; trying again will not help.
    throw Object.assign(new Error('database'), { refused: /^2[23]/.test(err.code || '') });
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function cleanChanges(input) {
    return (Array.isArray(input) ? input : []).slice(0, 300)
        .filter((c) => c && typeof c.name === 'string' && c.name)
        .map((c) => {
            const name = c.name.slice(0, 200);
            if (!['aspirational', 'realistic', 'backup'].includes(c.list)) return { name, list: null };
            return {
                name,
                list: c.list,
                url: /^https?:\/\//i.test(c.url) ? str(c.url, 500) : '',
                badges: (Array.isArray(c.badges) ? c.badges : []).slice(0, 20).map((b) => str(b, 40).replace(/,/g, ' ')).join(','),
                note: str(c.note, 4000).replace(/\0/g, ''),
                addedAt: Number.isNaN(Date.parse(c.addedAt)) ? new Date().toISOString() : new Date(c.addedAt).toISOString(),
            };
        });
}

export default async (req) => {
    if (!sameOrigin(req)) return json({ error: 'Refused' }, 403);
    const action = new URL(req.url).pathname.replace(/^\/api\/family\/?/, '');
    const code = readCookie(req);
    let body = {};
    if (req.method === 'POST') {
        const text = await req.text();
        if (text.length > 200_000) return json({ error: 'Your list is too large to save.' }, 413);
        try { body = JSON.parse(text || '{}') || {}; } catch { return json({ error: 'Invalid data.' }, 400); }
    }

    try {
        if (req.method === 'POST' && action === 'forget') return unknown();

        if (req.method === 'POST' && action === 'join') {
            const wanted = tidyCode(body.code);
            const lists = wanted && await rpc('family_open', { code: wanted });
            if (!lists) return json({ error: 'We could not find a list with that code. Please check it and try again.' }, 404);
            return opened(wanted, lists);
        }

        if (action) return json({ error: 'Not found' }, 404);

        if (req.method === 'GET') {
            if (!code) return json({ code: null });
            const lists = await rpc('family_open', { code });
            return lists ? opened(code, lists) : unknown();
        }
        if (req.method === 'POST') {
            const changes = cleanChanges(body.changes);
            const lists = code && await rpc('family_change', { code, changes });
            if (lists) return opened(code, lists);
            const fresh = newCode();
            return opened(fresh, await rpc('family_create', { code: fresh, changes }));
        }
        if (req.method === 'DELETE') {
            if (code) await rpc('family_delete', { code });
            return unknown();
        }
        return json({ error: 'Method not allowed' }, 405);
    } catch (err) {
        if (err.refused) return json({ error: 'Your list is too large to save.' }, 422);
        return json({ error: 'We could not reach the saved lists just now. Please try again in a few minutes.' }, 503);
    }
};

export const config = {
    path: ['/api/family', '/api/family/*'],
    rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
