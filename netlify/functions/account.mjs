// DELETE /api/account -> permanently delete the signed-in parent's account
// and their saved shortlist (the right to erasure under UK GDPR).

import { getStore } from '@netlify/blobs';
import { admin } from '@netlify/identity';
import { json, requireUser, sameOrigin } from '../lib/auth.mjs';

export default async (req) => {
    if (req.method !== 'DELETE') return json({ error: 'Method not allowed' }, 405);
    if (!sameOrigin(req)) return json({ error: 'Refused' }, 403);

    const user = await requireUser(req);
    if (!user) return json({ error: 'Please sign in again.' }, 401);

    await getStore({ name: 'shortlists', consistency: 'strong' }).delete(user.id);

    try {
        await admin.deleteUser(user.id);
    } catch (err) {
        console.error('Identity user delete failed', err && err.message);
        return json({
            error: 'Your saved shortlist was deleted, but we could not remove your login automatically. Please email the school office and we will remove it for you.',
        }, 502);
    }
    return json({ ok: true });
};

export const config = { path: '/api/account' };
