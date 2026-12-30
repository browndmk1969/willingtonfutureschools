// The site's Supabase project (London). The publishable key is meant to be public:
// it can only read the school listings and start a sign-in. Everything else needs a
// signed-in parent's token. Never put a secret or service_role key here.

const env = (name) => globalThis.Netlify?.env.get(name);

export const SUPABASE_URL = 'https://yysprprhvlhlmtuqhlad.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_LoQv6Uu-K3oSkOWJCPbvOg_i-w8NfUH';

export function supabase(path, { method = 'GET', body, token, timeout = 5000 } = {}) {
    // The two settings below are only for testing against another database.
    return fetch((env('SUPABASE_URL') || SUPABASE_URL) + path, {
        method,
        headers: { apikey: env('SUPABASE_PUBLISHABLE_KEY') || SUPABASE_KEY, 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
    });
}
