// Parent logins and shortlists.
//
// Parents sign in with a code sent to their email address, so there is no password.
// Supabase's tokens are kept in cookies that page scripts cannot read. The sign-in
// lasts until the parent signs out, or 400 days after their last visit.
//
//   POST   /api/account/code    {email}         send a sign-in code
//   POST   /api/account/verify  {email, code}   sign in
//   GET    /api/account                         { email, lists }, or { email: null }
//   POST   /api/account         {changes}       add, change or remove schools
//   POST   /api/account/logout                  sign out on this device
//   DELETE /api/account                         delete the login and shortlist

import { supabase } from '../lib/supabase.mjs';

const PATH = '/api/account';
const STAY = 400 * 86400; // the longest browsers allow

const cookie = (name, value, age) => `${name}=${value}; Path=${PATH}; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const signedIn = (s) => [cookie('wfs_token', s.access_token, Math.max(60, (s.expires_in || 3600) - 60)), cookie('wfs_refresh', s.refresh_token, STAY)];
const signedOut = () => [cookie('wfs_token', '', 0), cookie('wfs_refresh', '', 0)];

function json(body, status = 200, cookies = []) {
    const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    cookies.forEach((c) => headers.append('set-cookie', c));
    return new Response(JSON.stringify(body), { status, headers });
}

function readCookie(req, name) {
    const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9._-]+)`));
    return m ? m[1] : null;
}

// Refuse requests that a different website tried to make on a parent's behalf.
function sameOrigin(req) {
    const origin = req.headers.get('origin');
    return origin ? origin === new URL(req.url).origin : req.method === 'GET';
}

// Shown to the parent as it is.
class Problem extends Error {
    constructor(message, status) { super(message); this.status = status; }
}

async function failure(res, what) {
    const err = await res.json().catch(() => ({}));
    const code = String(err.error_code || err.code || '');
    console.error(what, res.status, code);
    return code;
}

async function sendCode(email) {
    const res = await supabase('/auth/v1/otp', { method: 'POST', body: { email, create_user: true }, timeout: 9000 });
    if (res.ok) return;
    const code = await failure(res, 'send code');
    if (code === 'over_email_send_rate_limit' || res.status === 429) {
        throw new Problem('We have just sent a code, or too many people are signing in at once. Check your inbox, or try again in a few minutes.', 429);
    }
    if (/email_address|validation_failed/.test(code)) throw new Problem('We could not send to that address. Please check it and try again.', 400);
    throw new Problem('We could not send the email just now. Please try again in a few minutes.', 503);
}

async function verify(email, token) {
    const res = await supabase('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token } });
    if (res.ok) return res.json();
    await failure(res, 'verify code');
    if (res.status === 429) throw new Problem('Too many attempts. Please wait a few minutes and try again.', 429);
    if (res.status >= 500) throw new Error('auth unavailable');
    throw new Problem('That code is not right or has expired. Please check it, or ask for a new one.', 400);
}

// A new session, or null if the parent has to sign in again.
async function refresh(token) {
    if (!token) return null;
    const res = await supabase('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: token } });
    if (res.ok) return res.json();
    await failure(res, 'refresh');
    // Never sign a parent out because Supabase is busy or down.
    if (res.status >= 500 || res.status === 429) throw new Error('auth unavailable');
    return null;
}

// The email address inside a token that Supabase has just accepted.
function emailIn(token) {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).email;
}

// Call a database function as the signed-in parent. Returns null if they are signed out.
async function asParent(req, name, body = {}) {
    let token = readCookie(req, 'wfs_token');
    let cookies = [];
    for (let attempt = 0; attempt < 2; attempt++) {
        if (!token) {
            const session = await refresh(readCookie(req, 'wfs_refresh'));
            if (!session) return null;
            token = session.access_token;
            cookies = signedIn(session);
        }
        const res = await supabase(`/rest/v1/rpc/${name}`, { method: 'POST', body, token });
        if (res.ok) return { data: res.status === 204 ? null : await res.json(), email: emailIn(token), cookies };
        const code = await failure(res, name);
        if (/^2[23]/.test(code) && code !== '23503') throw new Problem('Your list is too large to save.', 422);
        // An expired token, or an account that has been deleted on another device.
        if (res.status !== 401 && res.status !== 403 && code !== '23503') throw new Error('database unavailable');
        token = null;
    }
    return null;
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

const listAnswer = (r) => (r ? json({ email: r.email, lists: r.data }, 200, r.cookies) : json({ email: null }, 200, signedOut()));

export default async (req) => {
    if (!sameOrigin(req)) return json({ error: 'Refused' }, 403);
    const action = `${req.method} ${new URL(req.url).pathname.slice(PATH.length).replace(/^\//, '')}`.trim();
    let body = {};
    if (req.method === 'POST') {
        const text = await req.text();
        if (text.length > 200_000) return json({ error: 'Your list is too large to save.' }, 413);
        try { body = JSON.parse(text || '{}') || {}; } catch { return json({ error: 'Invalid data.' }, 400); }
    }
    const email = str(body.email, 200).trim().toLowerCase();

    try {
        switch (action) {
            case 'POST code':
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Problem('Please enter a full email address.', 400);
                await sendCode(email);
                return json({ ok: true });
            case 'POST verify': {
                const session = await verify(email, str(body.code, 40).replace(/\D/g, ''));
                return json({ email }, 200, signedIn(session));
            }
            case 'GET':
                if (!readCookie(req, 'wfs_token') && !readCookie(req, 'wfs_refresh')) return json({ email: null });
                return listAnswer(await asParent(req, 'my_shortlist'));
            case 'POST':
                return listAnswer(await asParent(req, 'change_my_shortlist', { changes: cleanChanges(body.changes) }));
            case 'POST logout': {
                const token = readCookie(req, 'wfs_token');
                if (token) await supabase('/auth/v1/logout?scope=local', { method: 'POST', token }).catch(() => {});
                return json({ email: null }, 200, signedOut());
            }
            case 'DELETE':
                if (!await asParent(req, 'delete_my_account')) throw new Problem('Please sign in again, then delete your account.', 401);
                return json({ email: null }, 200, signedOut());
            default:
                return json({ error: 'Not found' }, 404);
        }
    } catch (err) {
        if (err instanceof Problem) return json({ error: err.message }, err.status);
        console.error(action, err.message);
        return json({ error: 'We could not reach the saved lists just now. Please try again in a few minutes.' }, 503);
    }
};

export const config = {
    // Netlify reads this block without running it, so the paths must be written out.
    path: ['/api/account', '/api/account/*'],
    rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
