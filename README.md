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

`privacy.html` and `robots.txt` stay public.
