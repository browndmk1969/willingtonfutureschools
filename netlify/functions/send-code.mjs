// Sends the sign-in code, through EmailJS.
//
// Supabase calls this (its "Send Email" hook) each time a parent asks for a code. It
// signs each call, and anything not signed is refused, so nobody else can send email
// from here.
//
// Set in Netlify, never here, because this repository is public:
//   SEND_EMAIL_HOOK_SECRET   from Supabase, starts "v1,whsec_"
//   EMAILJS_PRIVATE_KEY      from EmailJS, Account
//   EMAILJS_TEMPLATE_ID      the sign-in code template in EmailJS

import { createHmac, timingSafeEqual } from 'node:crypto';

// These two only identify the EmailJS account. EmailJS must be set to require the
// private key as well, or anyone could send with them.
const EMAILJS_PUBLIC_KEY = 'nTds_P0AlSGS9L0MK';
const EMAILJS_SERVICE_ID = 'service_av9onas';

const env = (name) => (globalThis.Netlify?.env.get(name) || '').trim();
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const answer = (status, message) => Response.json(message ? { error: { http_code: status, message } } : {}, { status });

// The signature scheme is Standard Webhooks (standardwebhooks.com).
function fromSupabase(req, body, secret) {
    const id = req.headers.get('webhook-id') || '';
    const time = req.headers.get('webhook-timestamp') || '';
    if (!id || !(Math.abs(Date.now() / 1000 - Number(time)) < 300)) return false;
    const key = Buffer.from(secret.replace(/^v1,whsec_/, ''), 'base64');
    const expected = createHmac('sha256', key).update(`${id}.${time}.${body}`).digest();
    return (req.headers.get('webhook-signature') || '').split(' ').some((part) => {
        const given = Buffer.from(part.replace(/^v1,/, ''), 'base64');
        return given.length === expected.length && timingSafeEqual(given, expected);
    });
}

async function send(params, signal) {
    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            service_id: EMAILJS_SERVICE_ID,
            template_id: env('EMAILJS_TEMPLATE_ID'),
            user_id: EMAILJS_PUBLIC_KEY,
            accessToken: env('EMAILJS_PRIVATE_KEY'),
            template_params: params,
        }),
        signal,
    });
    return { ok: res.ok, status: res.status, text: await res.text() };
}

export default async (req) => {
    if (req.method !== 'POST') return answer(405, 'Not allowed');
    const secret = env('SEND_EMAIL_HOOK_SECRET');
    if (!secret || !env('EMAILJS_PRIVATE_KEY') || !env('EMAILJS_TEMPLATE_ID')) {
        console.error('send-code: a setting is missing in Netlify');
        return answer(500, 'Email is not set up');
    }
    const body = await req.text();
    if (!fromSupabase(req, body, secret)) return answer(401, 'Refused');

    const { user, email_data: data } = JSON.parse(body);
    // The site only uses sign-in codes. Send nothing for Supabase's other emails.
    if (!['signup', 'magiclink'].includes(data?.email_action_type) || !data.token || !user?.email) return answer(200);

    try {
        const signal = AbortSignal.timeout(4000); // Supabase gives up after 5 seconds
        // "email" and "passcode" are the names in EmailJS's own One-Time Password template.
        const params = { to_email: user.email, code: data.token, email: user.email, passcode: data.token };
        let sent = await send(params, signal);
        if (sent.status === 429) { // EmailJS accepts one email a second
            await wait(1100);
            sent = await send(params, signal);
        }
        if (sent.ok) return answer(200);
        console.error('EmailJS refused', sent.status, sent.text.slice(0, 200));
    } catch (err) {
        console.error('EmailJS unavailable', err.message);
    }
    return answer(500, 'The email could not be sent');
};

export const config = { path: '/api/send-code' };
