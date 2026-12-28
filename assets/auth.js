/*
 * Parent accounts for Willington Future Schools.
 *
 * Uses Netlify Identity (the site's own /.netlify/identity service) for
 * sign-in, and /api/shortlist (a Netlify Function backed by Netlify Blobs)
 * to keep each parent's shortlist in step across their devices.
 *
 * Pages keep using sessionStorage "willington_session" ({ email, name }) and
 * localStorage "willington_shortlists" as before. This file fills those in
 * from the real account and copies shortlist changes up to the server.
 */
(function () {
    'use strict';

    var IDENTITY = '/.netlify/identity';
    var TOKENS_KEY = 'wfs_auth';
    var SESSION_KEY = 'willington_session';
    var LISTS_KEY = 'willington_shortlists';
    var PENDING_KEY = 'wfs_shortlist_pending';

    // ---- token storage ----------------------------------------------------

    function readTokens() {
        try { return JSON.parse(localStorage.getItem(TOKENS_KEY) || 'null'); } catch (e) { return null; }
    }

    function saveTokens(t) {
        localStorage.setItem(TOKENS_KEY, JSON.stringify({
            access_token: t.access_token,
            refresh_token: t.refresh_token,
            expires_at: Date.now() + (Number(t.expires_in) || 3600) * 1000
        }));
    }

    function clearLocalState() {
        var session = readSession();
        localStorage.removeItem(TOKENS_KEY);
        localStorage.removeItem(PENDING_KEY);
        sessionStorage.removeItem(SESSION_KEY);
        // Do not leave a parent's shortlist behind on a shared computer.
        if (session && session.email) {
            try {
                var all = JSON.parse(localStorage.getItem(LISTS_KEY) || '{}');
                delete all[session.email];
                localStorage.setItem(LISTS_KEY, JSON.stringify(all));
            } catch (e) { /* ignore */ }
        }
    }

    function readSession() {
        try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
    }

    // ---- Identity API -----------------------------------------------------

    function errorMessage(body, status) {
        var raw = body && (body.error_description || body.msg || body.message || body.error);
        var text = String(raw || '');
        if (/not confirmed/i.test(text)) {
            return 'Please confirm your email address first, using the link we sent you.';
        }
        if (/invalid.*(grant|password|login)|no user found/i.test(text)) return 'That email address and password do not match.';
        if (/already.*registered|already exists/i.test(text)) return 'An account with this email already exists. Please sign in, or use "Forgot password?".';
        if (/signups not allowed|disabled/i.test(text)) return 'New accounts are not open at the moment. Please contact the school office.';
        if (status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
        return text || 'Something went wrong. Please try again.';
    }

    function call(path, options) {
        return fetch(IDENTITY + path, options).then(function (res) {
            return res.text().then(function (text) {
                var body = null;
                try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
                if (!res.ok) {
                    var err = new Error(errorMessage(body, res.status));
                    err.status = res.status;
                    throw err;
                }
                return body;
            });
        });
    }

    function postJson(path, data, token) {
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        return call(path, { method: 'POST', headers: headers, body: JSON.stringify(data) });
    }

    function tokenGrant(params) {
        return call('/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(params).toString()
        });
    }

    var refreshing = null;
    function getToken() {
        var t = readTokens();
        if (!t || !t.access_token) return Promise.resolve(null);
        if (t.expires_at - Date.now() > 60 * 1000) return Promise.resolve(t.access_token);
        if (!refreshing) {
            refreshing = tokenGrant({ grant_type: 'refresh_token', refresh_token: t.refresh_token })
                .then(function (fresh) { saveTokens(fresh); return fresh.access_token; })
                .catch(function (err) {
                    if (err.status === 400 || err.status === 401) { localStorage.removeItem(TOKENS_KEY); return null; }
                    throw err;
                })
                .then(function (v) { refreshing = null; return v; }, function (e) { refreshing = null; throw e; });
        }
        return refreshing;
    }

    function fetchUser() {
        return getToken().then(function (token) {
            if (!token) return null;
            return call('/user', { headers: { Authorization: 'Bearer ' + token } }).catch(function (err) {
                if (err.status === 401) { localStorage.removeItem(TOKENS_KEY); return null; }
                throw err;
            });
        }).then(function (user) {
            if (!user) return null;
            var name = (user.user_metadata && user.user_metadata.full_name) || user.email;
            var session = { email: String(user.email).toLowerCase(), name: name, id: user.id };
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
            window.dispatchEvent(new Event('wfs:shortlist'));
            return session;
        });
    }

    // ---- shortlist sync ---------------------------------------------------

    var EMPTY = function () { return { aspirational: [], realistic: [], backup: [] }; };

    function localList(email) {
        try { return JSON.parse(localStorage.getItem(LISTS_KEY) || '{}')[email] || null; } catch (e) { return null; }
    }

    function setLocalList(email, data) {
        var all = {};
        try { all = JSON.parse(localStorage.getItem(LISTS_KEY) || '{}'); } catch (e) { all = {}; }
        all[email] = data;
        localStorage.setItem(LISTS_KEY, JSON.stringify(all));
    }

    function count(d) {
        if (!d) return 0;
        return ['aspirational', 'realistic', 'backup'].reduce(function (n, k) {
            return n + (Array.isArray(d[k]) ? d[k].length : 0);
        }, 0);
    }

    function api(method, path, body, keepalive) {
        return getToken().then(function (token) {
            if (!token) throw Object.assign(new Error('Not signed in'), { status: 401 });
            var opts = { method: method, headers: { Authorization: 'Bearer ' + token }, keepalive: !!keepalive };
            if (body !== undefined) {
                opts.headers['Content-Type'] = 'application/json';
                opts.body = JSON.stringify(body);
            }
            return fetch(path, opts).then(function (res) {
                return res.json().catch(function () { return {}; }).then(function (data) {
                    if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
                    return data;
                });
            });
        });
    }

    var pushTimer = null;
    function pushNow(keepalive) {
        clearTimeout(pushTimer);
        pushTimer = null;
        var session = readSession();
        if (!session || localStorage.getItem(PENDING_KEY) !== session.email) return Promise.resolve();
        return api('PUT', '/api/shortlist', localList(session.email) || EMPTY(), keepalive).then(function () {
            if (localStorage.getItem(PENDING_KEY) === session.email) localStorage.removeItem(PENDING_KEY);
        }).catch(function (err) { console.warn('Shortlist not saved to your account yet:', err.message); });
    }

    // Called by pages after they save the shortlist locally.
    function shortlistChanged() {
        var session = readSession();
        if (!session) return;
        localStorage.setItem(PENDING_KEY, session.email);
        window.dispatchEvent(new Event('wfs:shortlist'));
        clearTimeout(pushTimer);
        pushTimer = setTimeout(pushNow, 600);
    }

    // Bring this device's copy in line with the account. Resolves true if the
    // local shortlist changed (so the page should redraw).
    function syncShortlist() {
        var session = readSession();
        if (!session) return Promise.resolve(false);
        if (localStorage.getItem(PENDING_KEY) === session.email) {
            return pushNow().then(function () { return false; });
        }
        return api('GET', '/api/shortlist').then(function (res) {
            var local = localList(session.email);
            if (!res.shortlist) {
                // First sign-in with an account: keep any list made on this device.
                if (count(local) > 0) { localStorage.setItem(PENDING_KEY, session.email); return pushNow().then(function () { return false; }); }
                return false;
            }
            if (JSON.stringify(res.shortlist) === JSON.stringify(local)) return false;
            setLocalList(session.email, res.shortlist);
            window.dispatchEvent(new Event('wfs:shortlist'));
            return true;
        }).catch(function (err) {
            console.warn('Could not load your saved shortlist:', err.message);
            return false;
        });
    }

    window.addEventListener('pagehide', function () { if (pushTimer) pushNow(true); });

    // ---- page helpers -----------------------------------------------------

    function goToSignIn() {
        var next = location.pathname + location.search;
        location.replace('/index.html?next=' + encodeURIComponent(next));
    }

    function safeNext(value) {
        if (typeof value !== 'string' || value.charAt(0) !== '/' || value.indexOf('//') === 0 || value.indexOf('\\') !== -1) return '/main.html';
        if (value === '/' || value.indexOf('/index.html') === 0) return '/main.html';
        return value;
    }

    // For pages that need a signed-in parent. Resolves with { email, name }
    // or sends the visitor to the sign-in page.
    function requireSignIn() {
        if (!readTokens()) { goToSignIn(); return new Promise(function () {}); }
        var cached = readSession();
        var check = fetchUser().then(function (s) {
            if (!s) { clearLocalState(); goToSignIn(); return new Promise(function () {}); }
            return s;
        }, function () {
            // Offline or Identity unreachable: carry on with what this tab knows.
            if (cached) return cached;
            goToSignIn();
            return new Promise(function () {});
        });
        return check;
    }

    function logout() {
        var done = function () { clearLocalState(); location.href = '/index.html'; };
        var flush = pushTimer ? pushNow() : Promise.resolve();
        flush.then(getToken).then(function (token) {
            if (!token) return;
            return fetch(IDENTITY + '/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
        }).catch(function () {}).then(done);
    }

    function deleteAccount() {
        return api('DELETE', '/api/account').then(function () { clearLocalState(); });
    }

    // ---- sign-in page actions ---------------------------------------------

    function signup(name, email, password) {
        return postJson('/signup', { email: email, password: password, data: { full_name: name } })
            .then(function (user) {
                // If the site is set to confirm automatically, sign straight in.
                if (user && user.confirmed_at) return login(email, password).then(function () { return { signedIn: true }; });
                return { signedIn: false };
            });
    }

    function login(email, password) {
        return tokenGrant({ grant_type: 'password', username: email, password: password })
            .then(function (t) { saveTokens(t); return fetchUser(); });
    }

    function requestPasswordReset(email) {
        return postJson('/recover', { email: email });
    }

    function setNewPassword(password) {
        return getToken().then(function (token) {
            return call('/user', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
                body: JSON.stringify({ password: password })
            });
        });
    }

    // Handles the links in Identity's emails (#confirmation_token=..., #recovery_token=...).
    // Resolves with { type: 'confirmed' | 'recovery' | 'error' | null, message? }.
    function handleEmailLink() {
        var hash = location.hash.replace(/^#/, '');
        if (!hash) return Promise.resolve({ type: null });
        var params = new URLSearchParams(hash);
        var clearHash = function () { history.replaceState(null, '', location.pathname + location.search); };
        var token = params.get('confirmation_token') || params.get('recovery_token');
        if (params.get('error_description') || params.get('error')) {
            clearHash();
            return Promise.resolve({ type: 'error', message: params.get('error_description') || 'That link did not work.' });
        }
        if (!token) return Promise.resolve({ type: null });
        var type = params.get('confirmation_token') ? 'signup' : 'recovery';
        clearHash();
        return postJson('/verify', { token: token, type: type }).then(function (t) {
            saveTokens(t);
            return fetchUser().then(function () { return { type: type === 'signup' ? 'confirmed' : 'recovery' }; });
        }, function () {
            return { type: 'error', message: 'That link has expired or has already been used. Please try again.' };
        });
    }

    window.WFSAuth = {
        signup: signup,
        login: login,
        logout: logout,
        requestPasswordReset: requestPasswordReset,
        setNewPassword: setNewPassword,
        handleEmailLink: handleEmailLink,
        requireSignIn: requireSignIn,
        isSignedIn: function () { return !!readTokens(); },
        currentUser: fetchUser,
        syncShortlist: syncShortlist,
        shortlistChanged: shortlistChanged,
        deleteAccount: deleteAccount,
        safeNext: safeNext
    };
})();
