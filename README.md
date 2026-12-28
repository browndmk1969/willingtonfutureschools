# willingtonfutureschools
Online school directory for Willington families.

## Setup on Netlify

The site is protected by a shared family password, checked by a Netlify edge
function (`netlify/edge-functions/family-gate.js`). In Netlify, go to
Site configuration > Environment variables and add:

| Key | Value |
| --- | --- |
| `FAMILY_PASSWORD` | The password the school gives families |
| `GATE_SECRET` | A long random string nobody needs to remember |

Then redeploy. If either is missing, every page shows "The site is being set
up". Changing either value makes every device enter the password again.

`privacy.html`, `robots.txt`, the app icons and `manifest.webmanifest` stay public.

## Parent accounts (Netlify Identity + Netlify Blobs)

Each parent has one account that works on every device. Sign-in is handled by
Netlify Identity; each parent's shortlist is saved in Netlify Blobs by the
functions in `netlify/functions/` so it follows them between devices. The
family password above still guards the whole site.

### One-time setup in Netlify

1. **Turn on Identity:** Project configuration > Identity > Enable Identity.
2. **Registration:** leave it Open (anyone who knows the family password can
   register), or set it to Invite only and invite parents from the Identity tab.
3. **Confirmation emails:** keep "Autoconfirm" off so parents must confirm
   their email address.
4. **Email templates (optional):** Identity > Emails lets you change the wording
   of the confirmation and password reset emails. The links must stay pointing
   at the site's home page (the default).
5. **External providers:** leave Google/GitHub sign-in off.
6. Deploy. Netlify installs `@netlify/blobs` and `@netlify/identity` from
   `package.json` for the functions; there is still no build step for the pages.

Netlify Blobs needs no setup; the store is called `shortlists`.

### What is stored

- Netlify Identity: parent's email, name and hashed password.
- Netlify Blobs (`shortlists` store): one entry per parent, keyed by their
  Identity user id, holding their three lists and notes.
- Nothing about children.

### Admin tasks

- **Remove a parent:** Identity tab > the user > Delete user. Their saved
  shortlist is not removed by this; parents can remove both themselves with
  "Delete my account" on the My Shortlist page.
- **Yearly clean-up:** the privacy notice says accounts are removed at the end
  of the summer term when a child leaves Year 6. That is a manual job for now.

### Files

- `assets/auth.js`: sign-in, sign-out, password reset and shortlist sync in the browser.
- `netlify/functions/shortlist.mjs`: `GET`/`PUT /api/shortlist`.
- `netlify/functions/account.mjs`: `DELETE /api/account` (self-service deletion).
- `netlify/lib/auth.mjs`: checks the parent's sign-in token with Identity.

## Phone layout

`assets/mobile.css` and `assets/mobile.js` give phones (768px and below) a bottom tab
bar, one category at a time and tap-to-open guidance. They work from the same HTML as
the desktop site, so school edits in `main.html` show up in both. A new *section* in
`main.html` also needs a line in `GROUPS` at the top of `mobile.js`.

`manifest.webmanifest` lets parents add the site to their home screen.
