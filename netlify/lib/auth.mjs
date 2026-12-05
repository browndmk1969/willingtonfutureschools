// Shared helpers for the parent account functions.
//
// The browser sends the parent's Netlify Identity access token as
// "Authorization: Bearer <token>". We check it by asking the site's own
// Identity service who the token belongs to, so a forged or expired token
// is always refused.

export function json(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
        },
    });
}

// Refuse requests that a different website tried to make on a parent's behalf.
export function sameOrigin(req) {
    const origin = req.headers.get('origin');
    if (!origin) return req.method === 'GET';
    return origin === new URL(req.url).origin;
}

export async function requireUser(req) {
    const header = req.headers.get('authorization') || '';
    const match = header.match(/^Bearer\s+([A-Za-z0-9\-_.]+)$/);
    if (!match) return null;
    const identityUrl = new URL('/.netlify/identity/user', req.url);
    let res;
    try {
        res = await fetch(identityUrl, {
            headers: { authorization: `Bearer ${match[1]}` },
            redirect: 'manual',
        });
    } catch {
        return null;
    }
    if (!res.ok) return null;
    const user = await res.json().catch(() => null);
    if (!user || typeof user.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user.id)) return null;
    return user;
}
