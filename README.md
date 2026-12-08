# Circlefund on Netlify (free)

Same app as before (signup, dashboard, fundraiser pages, gifts, CSV export, password reset, Paystack, receipts), but it runs as a Netlify Function and keeps its data in Netlify Blobs, so it needs no server, no disk and no separate database.

## Deploy (about 15 minutes)
1. Create a GitHub repo and upload this folder's contents (not the folder itself, and not node_modules).
2. On netlify.com choose Add new site, then Import an existing project, and pick the repo. Leave the build settings as they are, since netlify.toml already has them.
3. Under Site configuration, Environment variables, add:
   - `APP_SECRET`: a long random string (needed for card payments). Never change it afterwards.
   - `RESEND_API_KEY` and `MAIL_FROM`: only when you want emails.
4. Under Site configuration, change the site name to something like `shola-home` so the address is `shola-home.netlify.app`.
5. Open the site, sign up, create a fundraiser, and give yourself 100 naira to check the whole flow.

Drag-and-drop deploys do not build functions, so use the GitHub route.

## Notes
- `BASE_URL` is optional. Netlify provides the site address automatically.
- Everything is stored as one JSON entry in Netlify Blobs. Saves check for clashes and retry, so simultaneous gifts are not lost (tested with a simulated store).
- Free plan limits are credit based. Check Netlify's pricing page for what happens when credits run out.
- `node test.mjs` runs the local tests.
