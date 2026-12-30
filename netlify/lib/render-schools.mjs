// Turns rows from the "schools" table into the cards on the guide page.
// main.html marks where each group goes with <!-- schools NAME -->.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const list = (badges) => String(badges || '').split(',').map((b) => b.trim()).filter(Boolean);

// Sort as a reader would: "The Tiffin Girls' School" sits under T for Tiffin.
const sortName = (s) => s.name.replace(/^The /, '').replace(/[’']/g, '');
const byName = (a, b) => sortName(a).localeCompare(sortName(b), 'en');

// Words describing the kind of school belong on its main card only. Otherwise searching
// "boarding" would also list every scholarship and admissions link.
const KIND = new Set(['day', 'coed', 'boys', 'girls', 'boarding', 'iseb', 'state', 'grammar', 'prep', '13+', '11+']);
const linkWords = (s, extra) => String(s.search_words || '').split(/\s+/).filter((w) => w && !KIND.has(w.toLowerCase())).concat(extra).join(' ');

const option = (label, call) => `<button type="button" class="bookmark-option" onclick="${call}">${label}</button>`;

function card(name, url, badges, search) {
    const iseb = badges.includes('ISEB') ? ' data-iseb="true"' : '';
    return `<div class="school-item"${iseb} data-search="${esc(search.toLowerCase())}" data-school-name="${esc(name)}" data-school-url="${esc(url)}" data-school-badges="${esc(badges.join(','))}">
<div class="school-item-header"><div class="school-name-section"><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)}</a></div>
<div class="bookmark-menu"><button type="button" class="bookmark-btn" onclick="toggleBookmarkMenu(event, this)" title="Add to shortlist" aria-label="Add to shortlist" aria-haspopup="true">☆</button>
<div class="bookmark-dropdown">${option('Add to Aspirational', "addToList(event, this, 'aspirational')")}${option('Add to Realistic', "addToList(event, this, 'realistic')")}${option('Add to Backup', "addToList(event, this, 'backup')")}${option('Remove', 'removeFromLists(event, this)')}</div></div></div>
<div class="school-details">${badges.map((b) => `<span class="badge">${esc(b)}</span>`).join(' ')}</div></div>`;
}

const link = (s) => `<div class="school-item" data-search="${esc(linkWords(s, 'admissions').toLowerCase())}"><a href="${esc(s.admissions_url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} - Admissions</a></div>`;

function group(name, schools) {
    if (name === 'admissions') return schools.filter((s) => s.admissions_url).map(link);
    if (name.startsWith('scholarships:')) {
        const section = name.slice('scholarships:'.length);
        return schools.filter((s) => s.section === section && s.scholarship_url)
            .map((s) => card(s.name, s.scholarship_url, list(s.scholarship_badges), linkWords(s, 'scholarships')));
    }
    return schools.filter((s) => s.section === name).map((s) => card(s.name, s.website, list(s.badges), s.search_words || ''));
}

export function renderSchools(html, rows) {
    const schools = [...rows].sort(byName);
    return html.replace(/<!-- schools ([a-z0-9:-]+) -->/g, (_, name) => '\n' + group(name, schools).join('\n') + '\n');
}
