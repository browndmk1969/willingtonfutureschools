# willingtonfutureschools
Online school directory for Willington families.

## How it works

Plain HTML pages on Netlify, with a Supabase database (project
`willington-future-schools`, London). There is no build step. The
guide needs no password; parents can sign in to keep their shortlist. Search engines are asked not to list the site, but anyone with the
address can open it.

| Part | Where |
| --- | --- |
| School listings | Supabase table `schools`, put into `main.html` by `netlify/edge-functions/guide.js` |
| Parent logins and shortlists | Supabase Auth, and tables `parents` and `shortlist_schools`, through `netlify/functions/account.mjs` |
| Shortlist in the browser | `assets/shortlist.js` |
| Reference form | Netlify Forms (`senior-school-reference`) |

## Changing a school

In Supabase, open Table Editor > `schools` and edit the row. The site shows the
change within about a minute. Each school is one row: its own website, scholarship
page and admissions page are columns, so a school only needs changing once. (Royal
Russell has two rows because it is listed under two sections.)

- `badges` are the labels on the card, separated by commas. Include `ISEB` to list
  the school under the ISEB filter.
- Untick `visible` to hide a school without deleting it.
- `section` decides where the school appears. The wording, dates and guidance
  between the lists is still in `main.html`.

`netlify/data/schools-fallback.json` is a copy used only if Supabase cannot be
reached. Refresh it now and then by exporting the table.

## Parent logins

Parents type their email address and get a code. There is no password, and they
stay signed in until they sign out. Anyone can save schools without signing in;
the list is added to their account when they do.

- Supabase holds the email address and the shortlist. Nothing else is asked for.
- The shortlist tables are closed to the public API. The only way in is the
  functions `my_shortlist`, `change_my_shortlist` and `delete_my_account`, which
  work only on the signed-in parent's own data.
- Accounts not used for 18 months are deleted each night by a `pg_cron` job.
- To remove a parent, delete them in Supabase under Authentication > Users. Their
  shortlist goes too.

### How the codes are sent

Supabase makes the code and passes it to `netlify/functions/send-code.mjs`, which
sends it with EmailJS. Supabase's own email settings and templates are not used.

1. **EmailJS:** a template with To Email `{{to_email}}`, subject `Your sign-in code`
   and a body containing `{{code}}`. No links: the site only accepts the code. Under
   Account > Security, set the API to **Server-side**, which needs the private key for
   every request. On the other settings, anyone could send with the public key in this
   repo. (Until this version is live, use Hybrid: the old site sends from the browser.)
2. **Netlify:** environment variables `EMAILJS_PRIVATE_KEY`, `EMAILJS_TEMPLATE_ID` and
   `SEND_EMAIL_HOOK_SECRET`. Redeploy after changing them.
3. **Supabase:** Authentication > Hooks > Send Email, type HTTPS, address
   `https://<the site>/api/send-code`. Its secret is `SEND_EMAIL_HOOK_SECRET`. Then
   raise the hourly email limit under Authentication > Rate Limits.

EmailJS's free plan sends 200 emails a month. After that nobody can sign in until the
next month, though parents already signed in are not affected.

The key in `netlify/lib/supabase.mjs` is Supabase's *publishable* key, which is
designed to be public. Never commit a secret or `service_role` key.

## Database changes

The SQL is in `supabase/migrations/`, in the order it was applied.

## Phone layout

`assets/mobile.css` and `assets/mobile.js` give phones (768px and below) a bottom tab
bar, one category at a time and tap-to-open guidance. They work from the same HTML as
the desktop site, so school edits in `main.html` show up in both. A new *section* in
`main.html` also needs a line in `GROUPS` at the top of `mobile.js`.

`manifest.webmanifest` lets parents add the site to their home screen.
