/*
 * The family shortlist.
 *
 * Schools are saved on this device at once and copied to the family's list on the
 * server (/api/family), which both parents' devices share. Only the schools that
 * changed are sent, so two parents editing at the same time do not undo each other.
 *
 * There is no sign-in. The server remembers the family's private code in a cookie.
 */
(function () {
    'use strict';

    var KEY = 'wfs_list'; // { code, lists, pending: { school name: change } }
    var LISTS = ['aspirational', 'realistic', 'backup'];

    function empty() { return { aspirational: [], realistic: [], backup: [] }; }

    function tidy(raw) {
        var out = empty();
        LISTS.forEach(function (k) {
            if (raw && Array.isArray(raw[k])) out[k] = raw[k].filter(function (s) { return s && s.name; }).map(function (s) {
                return { name: s.name, url: s.url || '', badges: Array.isArray(s.badges) ? s.badges : [], note: s.note || '', addedAt: s.addedAt || new Date().toISOString() };
            });
        });
        return out;
    }

    function byName(lists) {
        var map = {};
        LISTS.forEach(function (k) { lists[k].forEach(function (s) { map[s.name] = Object.assign({ list: k }, s); }); });
        return map;
    }

    function read() {
        var s = null;
        try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { /* start again */ }
        return { code: (s && s.code) || null, lists: tidy(s && s.lists), pending: (s && s.pending) || {} };
    }

    function write(state) {
        try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Could not save on this device', e); }
        window.dispatchEvent(new Event('wfs:shortlist'));
    }

    // Lists made before December 2026 were filed under the parent's email address.
    function bringOldListAcross() {
        try {
            var old = JSON.parse(localStorage.getItem('willington_shortlists') || 'null');
            var emails = old ? Object.keys(old) : [];
            if (!localStorage.getItem(KEY) && emails.length === 1) save(tidy(old[emails[0]]));
            // With several parents' lists on one device, leave them: we cannot tell whose is whose.
            if (emails.length <= 1) localStorage.removeItem('willington_shortlists');
            ['wfs_auth', 'wfs_shortlist_pending', 'willington_users'].forEach(function (k) { localStorage.removeItem(k); });
            sessionStorage.removeItem('willington_session');
        } catch (e) { console.warn('Old shortlist not brought across', e); }
    }

    // ---- changes ----------------------------------------------------------

    function save(lists) {
        var state = read();
        var before = byName(state.lists), after = byName(tidy(lists));
        Object.keys(after).forEach(function (n) {
            if (JSON.stringify(after[n]) !== JSON.stringify(before[n])) state.pending[n] = after[n];
        });
        Object.keys(before).forEach(function (n) { if (!after[n]) state.pending[n] = { name: n, list: null }; });
        state.lists = tidy(lists);
        write(state);
        clearTimeout(timer);
        timer = setTimeout(sync, 500);
    }

    // The server's list, with anything this device has not sent yet on top.
    function overlay(lists, pending) {
        var out = tidy(lists);
        Object.keys(pending).forEach(function (n) {
            var c = pending[n], place = null;
            LISTS.forEach(function (k) {
                var i = out[k].findIndex(function (s) { return s.name === n; });
                if (i === -1) return;
                if (k === c.list) place = i; else out[k].splice(i, 1);
            });
            if (!c.list) return;
            if (place === null) out[c.list].push(c); else out[c.list][place] = c;
        });
        return tidy(out);
    }

    // ---- server -----------------------------------------------------------

    function call(method, path, body, keepalive) {
        return fetch('/api/family' + path, {
            method: method,
            keepalive: !!keepalive,
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined
        }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
                if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status });
                return data;
            });
        });
    }

    var timer = null, checked = false, lastSync = 0, problem = null;
    var queue = Promise.resolve();
    function inTurn(work) { return (queue = queue.then(work, work)); }

    function changesIn(pending) { return Object.keys(pending).map(function (n) { return pending[n]; }); }

    function accept(answer, sent) {
        var state = read();
        Object.keys(sent || {}).forEach(function (n) {
            if (JSON.stringify(state.pending[n]) === JSON.stringify(sent[n])) delete state.pending[n];
        });
        write({ code: answer.code, lists: overlay(answer.lists, state.pending), pending: state.pending });
    }

    function openList() {
        return call('GET', '').then(function (answer) {
            var state = read();
            if (answer.code) return accept(answer);
            if (!state.code) return;
            // The cookie has gone but this device still knows its code.
            return call('POST', '/join', { code: state.code }).then(function (a) { accept(a); }, function (err) {
                if (err.status !== 404) throw err;
                // The family deleted the list on another device.
                state = read();
                write({ code: null, lists: overlay(empty(), state.pending), pending: state.pending });
            });
        });
    }

    // Send what has changed here and fetch what has changed elsewhere.
    function sync() {
        clearTimeout(timer);
        timer = null;
        return inTurn(function () {
            var sent;
            return (checked ? Promise.resolve() : openList().then(function () { checked = true; })).then(function () {
                sent = read().pending;
                if (Object.keys(sent).length) return call('POST', '', { changes: changesIn(sent) }).then(function (a) { accept(a, sent); });
                if (Date.now() - lastSync > 5000 && lastSync) return openList();
            }).then(function () { lastSync = Date.now(); problem = null; }, function (err) {
                problem = err.message;
                console.warn('Shortlist kept on this device for now:', err.message);
            }).then(function () { window.dispatchEvent(new Event('wfs:shortlist-synced')); });
        });
    }

    // Use another family list on this device, bringing this device's schools along.
    function join(code) {
        clearTimeout(timer);
        return inTurn(function () {
            return call('POST', '/join', { code: code }).then(function (answer) {
                var mine = byName(read().lists), theirs = byName(tidy(answer.lists)), pending = {};
                Object.keys(mine).forEach(function (n) { if (!theirs[n]) pending[n] = mine[n]; });
                write({ code: answer.code, lists: overlay(answer.lists, pending), pending: pending });
                checked = true;
            });
        }).then(sync);
    }

    function leave(method, path) {
        clearTimeout(timer);
        return inTurn(function () {
            return call(method, path).then(function () { write({ code: null, lists: empty(), pending: {} }); });
        });
    }

    window.addEventListener('pagehide', function () {
        // Anything unsent stays "pending" and is sent again next time, which does no harm.
        var state = read();
        if (timer && Object.keys(state.pending).length) call('POST', '', { changes: changesIn(state.pending) }, true).catch(function () {});
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) sync(); });
    window.addEventListener('online', sync);

    window.WFSList = {
        get: function () { return read().lists; },
        save: save,
        code: function () { return read().code; },
        count: function () { var l = read().lists; return LISTS.reduce(function (n, k) { return n + l[k].length; }, 0); },
        unsent: function () { return Object.keys(read().pending).length > 0; },
        problem: function () { return problem; },
        sync: sync,
        join: join,
        forget: function () { return leave('POST', '/forget'); },
        remove: function () { return leave('DELETE', ''); }
    };

    bringOldListAcross();
    sync();
})();
