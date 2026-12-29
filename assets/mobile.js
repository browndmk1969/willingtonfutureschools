/*
 * Phone layout for Willington Future Schools.
 *
 * Adds a tab bar along the bottom of every signed-in page and, on the guide
 * itself, shows one category at a time instead of one very long page. All
 * styling is in mobile.css and only applies at 768px and below, so the desktop
 * site is unaffected. Load this in <head> without "defer": it marks the page
 * straight away so the long version never flashes up first. If it fails to
 * load, phones simply get the original layout.
 */
(function () {
    'use strict';

    var root = document.documentElement;
    if (!window.matchMedia || !window.HTMLDialogElement || !window.HTMLDialogElement.prototype.showModal) return;
    var phone = window.matchMedia('(max-width: 768px)');
    root.classList.add('m-ready');

    // iPhones need this for the bar to clear the home indicator. On Android it
    // does the opposite: the page is drawn behind the phone's own navigation
    // buttons and they cover the bar. So it is only set on iPhone and iPad.
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
        document.querySelector('meta[name="viewport"]').content += ', viewport-fit=cover';
    }

    var GROUPS = [
        ['Day schools', [['coed-day', 'Co-ed'], ['girls-day', 'Girls'], ['boys-day', 'Boys']]],
        ['Day & boarding schools', [['coed-boarding', 'Co-ed'], ['girls-boarding', 'Girls'], ['boys-boarding', 'Boys']]],
        ['Other routes', [['grammar', 'Grammar'], ['state', 'State'], ['prep-13', '13+ prep'], ['iseb', 'Schools using the ISEB test']]],
        ['Applying', [['timeline', 'Key dates'], ['admissions-info', 'How admissions work'], ['admissions-links', 'Admissions pages by school'], ['scholarships', 'Scholarships and bursaries'], ['glossary', 'Glossary']]]
    ];

    var ICONS = {
        schools: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
        dates: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
        shortlist: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>',
        more: '<path d="M4 7h16M4 12h16M4 17h16"/>'
    };

    function el(html) {
        var t = document.createElement('template');
        t.innerHTML = html.trim();
        return t.content.firstChild;
    }

    function pageName(path) {
        return (path.split('/').pop() || 'index').replace(/\.html$/, '');
    }

    var page = pageName(location.pathname);
    var onGuide = page === 'main';

    // ---- bottom sheets ----------------------------------------------------

    function makeSheet(id, inner) {
        var sheet = el('<dialog class="m-sheet" id="' + id + '" aria-labelledby="' + id + '-title">' + inner + '</dialog>');
        sheet.addEventListener('click', function (e) {
            if (e.target === sheet || e.target.closest('[data-close]')) sheet.close();
        });
        document.body.appendChild(sheet);
        return sheet;
    }

    // ---- tab bar ----------------------------------------------------------

    var moreSheet;

    function buildTabs() {
        var tab = function (key, href, label) {
            return '<a href="' + href + '" data-tab="' + key + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[key] + '</svg><span>' + label + '</span></a>';
        };
        var bar = el('<nav class="m-tabs" aria-label="Main">' +
            tab('schools', 'main.html', 'Schools') +
            tab('dates', 'main.html#timeline', 'Key dates') +
            tab('shortlist', 'my-shortlist.html', 'My list') +
            '<button type="button" data-tab="more" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS.more + '</svg><span>More</span></button></nav>');
        bar.querySelector('[data-tab="shortlist"]').appendChild(el('<b class="m-count" hidden></b>'));
        document.body.appendChild(bar);

        moreSheet = makeSheet('m-more', '<h2 id="m-more-title">More</h2><ul>' + [
            ['main.html#admissions-info', 'How admissions work'],
            ['main.html#scholarships', 'Scholarships and bursaries'],
            ['main.html#glossary', 'Glossary'],
            ['reference-form.html', 'Reference form'],
            ['how-to-use.html', 'How to use this site'],
            ['privacy.html', 'Privacy notice']
        ].map(function (l) { return '<li><a href="' + l[0] + '" data-close>' + l[1] + '</a></li>'; }).join('') +
            '</ul><button type="button" class="m-row" data-logout>Log out</button>' +
            '<button type="button" class="m-cancel" data-close>Close</button>');
        moreSheet.querySelector('[data-logout]').addEventListener('click', function () { window.WFSAuth.logout(); });
        bar.querySelector('[data-tab="more"]').addEventListener('click', function () { moreSheet.showModal(); });
    }

    function markTab() {
        var view = document.body.dataset.mview;
        var current = page === 'my-shortlist' ? 'shortlist' : !onGuide ? 'more' :
            view === 'timeline' ? 'dates' :
            ['admissions-info', 'scholarships', 'glossary'].indexOf(view) !== -1 ? 'more' : 'schools';
        document.querySelectorAll('.m-tabs [data-tab]').forEach(function (t) {
            if (t.dataset.tab === current) t.setAttribute('aria-current', 'page');
            else t.removeAttribute('aria-current');
        });
    }

    function showCount() {
        var n = 0;
        try {
            var session = JSON.parse(sessionStorage.getItem('willington_session') || 'null');
            var list = session && JSON.parse(localStorage.getItem('willington_shortlists') || '{}')[session.email];
            ['aspirational', 'realistic', 'backup'].forEach(function (k) {
                if (list && Array.isArray(list[k])) n += list[k].length;
            });
        } catch (e) { /* no count */ }
        var badge = document.querySelector('.m-count');
        var row = document.querySelector('.m-mylist small');
        if (row) row.textContent = n ? n + ' saved' : 'No schools saved yet';
        badge.hidden = n === 0;
        badge.textContent = n;
        badge.setAttribute('aria-label', n + (n === 1 ? ' school saved' : ' schools saved'));
    }

    // ---- guide: one category at a time ------------------------------------

    var search, results, homeScroll = 0;

    function viewFromUrl() {
        var id = location.hash.slice(1);
        return id === 'iseb' || (id && id !== 'home' && document.querySelector('main > section[id="' + CSS.escape(id) + '"]')) ? id : 'home';
    }

    function render() {
        var term = search.value.trim();
        var view = term ? 'search' : viewFromUrl();
        document.body.dataset.mview = view === 'home' || view === 'search' ? view : 'section';

        document.querySelectorAll('main > section').forEach(function (s) {
            var show = view === 'search' || s.id === view || (view === 'iseb' && s.querySelector('[data-iseb="true"]'));
            s.classList.toggle('m-off', !show);
        });
        document.querySelectorAll('.school-item').forEach(function (i) {
            i.classList.toggle('m-off', view === 'iseb' && i.getAttribute('data-iseb') !== 'true');
        });

        if (view === 'search') {
            var n = Array.prototype.filter.call(document.querySelectorAll('.school-item'), function (i) {
                return i.style.display !== 'none';
            }).length;
            results.firstChild.textContent = n === 0 ? 'No matches' : n + (n === 1 ? ' match' : ' matches');
        }
        document.body.dataset.mview = view === 'iseb' ? 'section' : document.body.dataset.mview;
        if (view === 'timeline' || view === 'admissions-info' || view === 'scholarships' || view === 'glossary') {
            document.body.dataset.mview = view;
        }
        markTab();
    }

    function jump(y) { window.scrollTo({ top: y, behavior: 'instant' }); }

    function clearSearch() {
        if (!search.value) return;
        search.value = '';
        window.searchSchools();
    }

    function go(id) {
        if (document.body.dataset.mview === 'home') homeScroll = window.scrollY;
        clearSearch();
        if (viewFromUrl() !== id) {
            history.pushState(null, '', id === 'home' ? location.pathname + location.search : '#' + id);
        }
        render();
        jump(0);
    }

    function buildGuide() {
        search = document.getElementById('schoolSearch');
        var count = function (id) {
            return document.querySelectorAll(id === 'iseb' ? '[data-iseb="true"]' : '#' + id + ' .school-item').length;
        };
        var cats = el('<div class="m-cats"></div>');
        GROUPS.forEach(function (g, gi) {
            var tiles = gi < 2;
            cats.appendChild(el('<section><h2>' + g[0] + '</h2><ul class="' + (tiles ? 'm-tiles' : 'm-list') + '">' + g[1].map(function (c) {
                var n = g[0] === 'Applying' ? 0 : count(c[0]);
                return '<li><a href="#' + c[0] + '"><span>' + c[1] + '</span>' + (n ? '<small>' + n + (tiles ? ' schools' : '') + '</small>' : '') + '</a></li>';
            }).join('') + '</ul></section>'));
        });
        cats.prepend(el('<a class="m-mylist" href="my-shortlist.html"><span>My list</span><small></small></a>'));
        document.querySelector('.search-container').after(cats);

        results = el('<div class="m-results" role="status"><span></span><button type="button">Clear search</button></div>');
        results.lastChild.addEventListener('click', function () { clearSearch(); render(); jump(0); });
        document.querySelector('.search-container').appendChild(results);
        document.querySelector('main').before(el('<a class="m-back" href="#home"><span aria-hidden="true">&lsaquo;</span> All categories</a>'));

        if (phone.matches) search.placeholder = 'Search all schools';
        search.setAttribute('enterkeyhint', 'search');
        search.addEventListener('input', function () {
            var was = document.body.dataset.mview;
            if (was === 'home') homeScroll = window.scrollY;
            render();
            if (phone.matches && was !== document.body.dataset.mview) jump(0);
        });
        search.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && phone.matches) search.blur();
        });

        // Links to a category open that category, wherever they are on the page.
        document.addEventListener('click', function (e) {
            var a = phone.matches && !e.metaKey && !e.ctrlKey && e.target.closest('a[href]');
            if (!a || a.target || a.origin !== location.origin || pageName(a.pathname) !== 'main') return;
            var id = a.hash.slice(1) || 'home';
            if (id !== 'home' && id !== 'iseb' && !document.getElementById(id)) return;
            e.preventDefault();
            e.stopPropagation();
            if (moreSheet.open) moreSheet.close();
            go(id);
        }, true);

        window.addEventListener('popstate', function () {
            if (!phone.matches) return;
            clearSearch();
            render();
            jump(document.body.dataset.mview === 'home' ? homeScroll : 0);
        });

        // Long guidance: headings first, tap to read.
        collapse(document.querySelectorAll('#home > h2, #admissions-info > h3, #glossary dt'), untilNextHeading);
        collapse(Array.prototype.filter.call(document.querySelectorAll('#scholarships > h3, #scholarships > h4, .grammar-section > h4'), function (h) {
            var isLabel = h.parentNode.id !== 'scholarships' && h.nextElementSibling.matches('.school-grid');
            return !isLabel && h.textContent.indexOf('Scholarship Links') === -1;
        }), untilNextHeading);
        shorten(document.querySelectorAll('main > section > h2 + .info-text'));
        render();
    }

    // ---- guide: saving a school -------------------------------------------

    function buildSaveSheet() {
        var target = null;
        var sheet = makeSheet('m-save', '<p class="m-kicker">Add to my list</p><h2 id="m-save-title"></h2>' +
            '<button type="button" class="m-pick" data-i="0"><strong>Aspirational</strong><span>A stretch, but worth aiming for</span></button>' +
            '<button type="button" class="m-pick" data-i="1"><strong>Realistic</strong><span>A good match</span></button>' +
            '<button type="button" class="m-pick" data-i="2"><strong>Backup</strong><span>A safe option</span></button>' +
            '<button type="button" class="m-row" data-i="3">Remove from my list</button>' +
            '<button type="button" class="m-cancel" data-close>Cancel</button>');

        document.addEventListener('click', function (e) {
            var btn = phone.matches && e.target.closest('.bookmark-btn');
            if (!btn) return;
            e.preventDefault();
            e.stopPropagation();
            target = btn;
            window.updateBookmarkMenuState(btn);
            sheet.querySelector('h2').textContent = btn.closest('.school-item').getAttribute('data-school-name');
            var options = btn.nextElementSibling.querySelectorAll('.bookmark-option');
            sheet.querySelectorAll('.m-pick').forEach(function (p) {
                p.setAttribute('aria-pressed', options[p.dataset.i].classList.contains('selected'));
            });
            sheet.querySelector('.m-row').hidden = !btn.classList.contains('bookmarked');
            sheet.showModal();
        }, true);

        sheet.addEventListener('click', function (e) {
            var pick = e.target.closest('[data-i]');
            if (!pick) return;
            sheet.close();
            // Use the page's own menu so desktop and phone save in the same way.
            target.nextElementSibling.querySelectorAll('.bookmark-option')[pick.dataset.i].click();
        });
    }

    // ---- tap-to-open headings ---------------------------------------------

    function collapse(heads, bodyOf) {
        if (!phone.matches) return;
        heads.forEach(function (h) {
            var body = bodyOf(h);
            var btn = el('<button type="button" class="m-fold" aria-expanded="false"></button>');
            while (h.firstChild) btn.appendChild(h.firstChild);
            h.appendChild(btn);
            h.classList.add('m-fold-head');
            body.forEach(function (n) { n.classList.add('m-folded'); });
            btn.addEventListener('click', function () {
                var open = btn.getAttribute('aria-expanded') !== 'true';
                btn.setAttribute('aria-expanded', open);
                body.forEach(function (n) { n.classList.toggle('m-folded', !open); });
            });
        });
    }

    function untilNextHeading(h) {
        var nodes = [];
        for (var n = h.nextElementSibling; n && !/^(H2|H3|H4|DT)$/.test(n.tagName); n = n.nextElementSibling) nodes.push(n);
        return nodes;
    }

    // Shows the first lines of an introduction with a "Read more" button.
    function shorten(boxes) {
        if (!phone.matches) return;
        boxes.forEach(function (box) {
            if (box.closest('#home') || box.textContent.trim().length < 200) return;
            var inner = el('<div class="m-short"></div>');
            while (box.firstChild) inner.appendChild(box.firstChild);
            var btn = el('<button type="button" class="m-readmore" aria-expanded="false">Read more</button>');
            btn.addEventListener('click', function () {
                var open = inner.classList.toggle('m-open');
                btn.setAttribute('aria-expanded', open);
                btn.textContent = open ? 'Show less' : 'Read more';
            });
            box.appendChild(inner);
            box.appendChild(btn);
        });
    }

    // ---- add to home screen -----------------------------------------------

    var installPrompt = null;
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installPrompt = e; });

    function buildInstall() {
        if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) return;
        var ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
        var sheet = makeSheet('m-install', '<h2 id="m-install-title">Add to your home screen</h2>' +
            '<p>It opens full screen from its own icon, like an app.</p><ol>' + (ios ?
                '<li>Tap your browser\u2019s <strong>Share</strong> button. It may be inside the <strong>\u2022\u2022\u2022</strong> menu.</li><li>Choose <strong>Add to Home Screen</strong>.</li>' :
                '<li>Open your browser\u2019s menu.</li><li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>') +
            '<li>Open it from the new icon. You may need to enter the family password and sign in once more.</li></ol>' +
            '<button type="button" class="m-cancel" data-close>Close</button>');
        var add = function () {
            var btn = el('<button type="button" class="m-row m-add">Add to home screen</button>');
            btn.addEventListener('click', function () {
                if (moreSheet.open) moreSheet.close();
                if (installPrompt) { installPrompt.prompt(); installPrompt = null; } else sheet.showModal();
            });
            return btn;
        };
        moreSheet.querySelector('ul').after(add());
        var cats = document.querySelector('.m-cats');
        if (cats) cats.appendChild(add());
    }

    function build() {
        buildTabs();
        if (onGuide) {
            buildGuide();
            buildSaveSheet();
        } else if (page === 'how-to-use') {
            collapse(document.querySelectorAll('.guide-section > h2'), function (h) {
                return Array.prototype.filter.call(h.parentNode.children, function (n) { return n !== h; });
            });
            collapse(document.querySelectorAll('.features-heading'), function (h) { return [h.nextElementSibling]; });
        } else if (page === 'reference-form') {
            shorten(document.querySelectorAll('.form-section > .info-text'));
        }
        buildInstall();
        markTab();
        showCount();
        window.addEventListener('wfs:shortlist', showCount);
        root.classList.add('m-built');
    }

    document.addEventListener('DOMContentLoaded', function () {
        // If anything goes wrong, go back to the original menus so nobody is stuck.
        try { build(); } catch (e) {
            console.error('Phone layout failed:', e);
            root.classList.remove('m-ready');
            document.querySelectorAll('.m-off').forEach(function (n) { n.classList.remove('m-off'); });
        }
    });
})();
