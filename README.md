# willingtonfutureschools
Online school directory for Willington families.

## How it works

Plain HTML pages on Netlify, with a Supabase database (project
`willington-future-schools`, London). There is no build step, no sign-in and no
password. Search engines are asked not to list the site, but anyone with the
address can open it.

| Part | Where |
| --- | --- |
| School listings | Supabase table `schools`, put into `main.html` by `netlify/edge-functions/guide.js` |
| Family shortlists | Supabase tables `family_lists` and `family_schools`, through `netlify/functions/family.mjs` |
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

## Family shortlists

A list is created when a family saves its first school. It has a random
16-character code, kept in a cookie on each device. Sharing the family link
(`/my-shortlist.html#family=CODE`) lets both parents use the same list.

- The database holds no name, email or password, and only a hash of the code. A
  lost code cannot be recovered by anyone unless another device still has the list.
- The list tables are closed to the public API. The only way in is the four
  `family_...` functions, which need the code.
- Lists nobody has opened for 18 months are deleted each night by a `pg_cron` job.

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
