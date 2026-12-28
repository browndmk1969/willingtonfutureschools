// Shared family password gate for Willington Future Schools.
//
// Every page except the privacy notice needs a cookie that is only issued
// after the family password has been entered. The check runs on Netlify's
// servers, so the school guide can no longer be read by simply knowing a
// page address.
//
// Configure in Netlify: Site configuration > Environment variables
// (scope must include "Functions"):
//   FAMILY_PASSWORD  - the password the school gives to families
//   GATE_SECRET      - a long random string (e.g. 40+ characters)
// Changing either value signs every device out of the gate.
// If either is missing the gate fails closed (pages are not served).

const COOKIE = 'wfs_access';
const UNLOCK_PATH = '/family-access';
const MAX_AGE_DAYS = 180;

const PUBLIC_PATHS = new Set([
    '/privacy', '/privacy.html', '/robots.txt', '/favicon.ico', '/favicon.svg',
    // Needed to add the site to a phone's home screen. Phones fetch these without
    // the gate cookie, and they hold only the site's name and icon.
    '/manifest.webmanifest',
    '/assets/icons/icon-192.png', '/assets/icons/icon-512.png',
    '/assets/icons/icon-maskable-512.png', '/assets/icons/apple-touch-icon.png',
]);

const enc = new TextEncoder();

async function hmacHex(secret, message) {
    const key = await crypto.subtle.importKey(
        'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
    return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

function readCookie(request, name) {
    const header = request.headers.get('cookie') || '';
    for (const part of header.split(';')) {
        const [k, ...v] = part.trim().split('=');
        if (k === name) return v.join('=');
    }
    return null;
}

// Only allow same-site relative paths as the post-unlock destination.
function safeNext(value) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
        return '/';
    }
    return value;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

const SECURITY_HEADERS = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow',
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
};

function unlockPage(next, { error = false, status = 200, message = '' } = {}) {
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png">
<link rel="icon" type="image/png" href="/assets/icons/icon-192.png">
<meta name="apple-mobile-web-app-title" content="Future Schools">
<meta name="theme-color" content="#8B0D23">
<meta name="robots" content="noindex">
<title>Family access - Willington Future Schools</title>
<style>
  :root { --burgundy:#8B0D23; --red:#C8102E; --cream:#FBF8F3; --ink:#1F1A17; --muted:#5A4F4A; --line:#E6DDD4; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family: Lato, Arial, sans-serif; background:var(--cream); color:var(--ink); min-height:100vh;
         display:flex; align-items:center; justify-content:center; padding:1.5rem; }
  main { background:#fff; border:1px solid var(--line); border-top:4px solid var(--burgundy); border-radius:4px;
         max-width:420px; width:100%; padding:2.25rem 2rem; }
  .crest { color:var(--red); font-size:1.4rem; }
  h1 { font-family: Georgia, 'Times New Roman', serif; font-weight:400; font-size:1.7rem; margin:0.4rem 0 0.6rem; }
  p { color:var(--muted); line-height:1.6; margin-bottom:1.2rem; }
  label { display:block; font-weight:700; margin-bottom:0.4rem; }
  input { width:100%; padding:0.85rem; font-size:16px; border:1px solid #CFC4BA; border-radius:4px; }
  input:focus { outline:3px solid rgba(139,13,35,0.25); border-color:var(--burgundy); }
  button { width:100%; margin-top:1rem; padding:0.9rem; background:var(--red); color:#fff; border:0; border-radius:4px;
           font-size:1rem; font-weight:700; cursor:pointer; }
  button:hover { background:var(--burgundy); }
  .error { background:#FBEAEA; color:#7A1020; border:1px solid #EBC3C8; padding:0.8rem; border-radius:4px; margin-bottom:1rem; }
  .small { font-size:0.88rem; margin:1.2rem 0 0; }
  a { color:var(--burgundy); }
</style>
</head>
<body>
<main>
  <div class="crest" aria-hidden="true">&#9733;</div>
  <h1>Willington Future Schools</h1>
  <p>This guide is for Willington families. Please enter the family password the school has given you. You only need to do this once on each device.</p>
  ${error ? '<div class="error" role="alert">That password is not right. Please check it with the school office.</div>' : ''}
  ${message ? `<div class="error" role="alert">${escapeHtml(message)}</div>` : ''}
  <form method="POST" action="${UNLOCK_PATH}">
    <input type="hidden" name="next" value="${escapeHtml(next)}">
    <label for="password">Family password</label>
    <input type="password" id="password" name="password" required autocomplete="current-password" autofocus>
    <button type="submit">Continue</button>
  </form>
  <p class="small"><a href="/privacy.html">Privacy notice</a></p>
</main>
<script>
  // Keep account email links (#confirmation_token=..., #recovery_token=...) working
  // when they are opened on a device that has not entered the family password yet.
  if (location.hash) { var n = document.querySelector('input[name=next]'); if (n && n.value.indexOf('#') === -1) n.value += location.hash; }
</script>
</body>
</html>`;
    return new Response(html, { status, headers: SECURITY_HEADERS });
}

export default async (request, context) => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (PUBLIC_PATHS.has(path)) return;

    // Netlify's own services (Identity sign-in, functions' internal calls).
    // Identity checks its own tokens, and the account functions refuse
    // anyone without a valid parent token, so the family password adds nothing here.
    if (path.startsWith('/.netlify/')) return;

    // Netlify Forms submissions post to "/". Let them through untouched so
    // form handling keeps working (they are protected by the honeypot as before).
    if (request.method === 'POST' && path !== UNLOCK_PATH) return;

    const password = Netlify.env.get('FAMILY_PASSWORD');
    const secret = Netlify.env.get('GATE_SECRET');
    if (!password || !secret) {
        // Name the missing setting (never its value) so the admin can fix it.
        const missing = [!password && 'FAMILY_PASSWORD', !secret && 'GATE_SECRET'].filter(Boolean).join(' and ');
        return unlockPage('/', { status: 503, message: `The site is being set up. Please try again later. (Missing setting: ${missing})` });
    }
    const expected = await hmacHex(secret, 'v1:' + password);

    if (path === UNLOCK_PATH) {
        if (request.method !== 'POST') {
            return unlockPage(safeNext(url.searchParams.get('next')));
        }
        const form = await request.formData();
        const next = safeNext(form.get('next'));
        const attempt = await hmacHex(secret, 'v1:' + String(form.get('password') || ''));
        if (!safeEqual(attempt, expected)) {
            // Slow down guessing a little; Netlify has no shared state for proper rate limiting here.
            await new Promise((r) => setTimeout(r, 1000));
            return unlockPage(next, { error: true, status: 401 });
        }
        const cookie = `${COOKIE}=${expected}; Path=/; Max-Age=${MAX_AGE_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
        return new Response(null, { status: 303, headers: { location: next, 'set-cookie': cookie, 'cache-control': 'no-store' } });
    }

    if (safeEqual(readCookie(request, COOKIE), expected)) return;

    const next = safeNext(path + url.search);
    return Response.redirect(new URL(`${UNLOCK_PATH}?next=${encodeURIComponent(next)}`, url), 302);
};

export const config = {
    path: '/*',
};
