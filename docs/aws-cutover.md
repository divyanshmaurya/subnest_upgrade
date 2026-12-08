# Moving subnest.ai from Vercel to AWS Amplify

Status on 2026-12-08, 01:30 ET: both names still point to Vercel (A 216.198.79.1 and the vercel-dns CNAME) and serve the Vercel build.

| Name | DNS today (GoDaddy) | TTL | Serves |
|---|---|---|---|
| `subnest.ai` | A `216.198.79.1` (Vercel) | 600 s | Vercel |
| `www.subnest.ai` | CNAME `d4e630ac4d70f4c7.vercel-dns-017.com` | 3600 s | Vercel |
| MX | `0 smtp.secureserver.net`, `10 mailstore1.secureserver.net` | — | GoDaddy mail: keep both |

Nameservers: `ns43.domaincontrol.com`, `ns44.domaincontrol.com` (GoDaddy).

Amplify app: `d3nqg9e784lz97` in us-east-1, branch `main`, default address
`https://main.d3nqg9e784lz97.amplifyapp.com`.

## 1. What was verified on the Amplify address (01:30 ET)

- `version.json` answers with `"host": "aws-amplify"`, the commit Amplify built, the AI address and the data address `https://d2n0105k6ebqic.cloudfront.net`.
- The product site loads, and the four security headers from `customHttp.yml` arrive (`x-frame-options: DENY`, `x-content-type-options: nosniff`, `referrer-policy`, `permissions-policy`).
- The AI function URL answers the Amplify origin, `https://subnest.ai` and `https://www.subnest.ai` with CORS headers; `ping` reports Gemini live; a request with no session comes back as **401 "Sign in to use AI features"** with CORS headers, not a network error.
- The data address sends `access-control-allow-origin: *`. Until the hourly sync's first run fills the bucket it answers 403, and the site uses the copy bundled with it.
- `/app/market`, `/terms` and `/privacy` return **404** (a 301 to a trailing slash, then 404): the single-page-app rewrite is missing. Add it first (below). The old host does this rewrite through `vercel.json`.

Not verifiable without your sign-in: signing in through Supabase from the Amplify origin, and an AI answer from a signed-in session. Test both in the morning (step 5).

### Add the rewrite (Amplify console)

Amplify → app `d3nqg9e784lz97` → **Hosting → Rewrites and redirects → Manage redirects** →
**Add rewrite** (or **Open text editor**) and put this rule **first**:

| Source address | Target address | Type |
|---|---|---|
| `</^[^.]+$\|\.(?!(css\|gif\|ico\|jpg\|jpeg\|js\|json\|png\|svg\|txt\|webp\|woff\|woff2\|ttf\|map\|pdf\|gz\|wasm\|data)$)([^.]+$)/>` | `/index.html` | 200 (Rewrite) |

In the text editor the same rule is:

```json
[
  {
    "source": "</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|json|png|svg|txt|webp|woff|woff2|ttf|map|pdf|gz|wasm|data)$)([^.]+$)/>",
    "target": "/index.html",
    "status": "200",
    "condition": null
  }
]
```

Files with those extensions (the scripts, `version.json`, `/data/records/*.json`) are served
as files; every other path (`/app/market`, `/terms`) gets the app. Save, then hard-refresh
`https://main.d3nqg9e784lz97.amplifyapp.com/app/market`.

### Turn on the SEC loans (Amplify console)

The hourly sync skips SEC filings until it has a contact to send, as the SEC asks of automated clients.
Amplify → app → **Hosting → Environment variables → Manage variables → Add new**:
`SEC_USER_AGENT` = `SubNest records sync <an email you read>`. Optionally add `SOCRATA_APP_TOKEN`
(a free app token from NYC Open Data) so city requests are not throttled. **Save**, then **Deployments →
Redeploy this version**: the sync function reads these when the backend is built.

## 2. Records to add at GoDaddy, in order

**Start the domain in Amplify.** Amplify → **Hosting → Custom domains → Add domain** →
`subnest.ai` → choose **Manual configuration** (DNS stays at GoDaddy) → map `www` to
`main`, and the root (`subnest.ai`) to `main` as well → Save. Amplify then shows two kinds
of records.

1. **Certificate validation record (first).** A CNAME such as
   `_abc123.subnest.ai` → `_xyz.acm-validations.aws`. In GoDaddy: **My Products → subnest.ai →
   DNS → Add New Record → CNAME**. Name = the part before `.subnest.ai`, Value = the target,
   TTL 1 hour. This changes nothing for visitors. **Never delete it afterwards**: the
   certificate cannot renew without it.
2. Wait until Amplify shows the domain as **Available** / ready (usually 15–45 minutes after
   the validation record resolves; it can take a few hours).
3. **Only then, `www`.** In GoDaddy edit the existing `www` CNAME (today
   `d4e630ac4d70f4c7.vercel-dns-017.com`) to the CloudFront target Amplify shows for `www`
   (it looks like `dxxxxxxxxxxxx.cloudfront.net`). TTL 1 hour.

## 3. The root domain (`subnest.ai`)

GoDaddy cannot point a bare domain at a hostname (no ALIAS/ANAME records), so the root needs
one of two routes:

- **A. Forward the root to www in GoDaddy (recommended).** GoDaddy → subnest.ai → **Forwarding
  → Domain → Add forwarding** → `https://www.subnest.ai`, **301 permanent**, **Forward only**.
  GoDaddy replaces the root A record with its forwarding servers. Steps: one form. Waiting:
  minutes to an hour. Mail is unaffected (MX records stay). Cost: none.
- **B. Move DNS to Route 53.** Create a hosted zone for `subnest.ai`, recreate every record
  (the two MX records, the certificate CNAME, any TXT/SPF records), then change the
  nameservers at GoDaddy to the four Route 53 ones; Amplify can then point the root with an
  alias record. Steps: about ten, and a mistake drops mail. Waiting: nameserver changes can
  take up to 48 hours. Cost: $0.50 a month per hosted zone plus queries.

Recommendation: **A**. It is one form, keeps mail where it is, and can be undone in a minute.

## 4. What else changes with the address

- **Supabase** → Authentication → URL Configuration: set **Site URL** to
  `https://www.subnest.ai` and keep these in **Redirect URLs**:
  `https://www.subnest.ai/**`, `https://subnest.ai/**`,
  `https://main.d3nqg9e784lz97.amplifyapp.com/**`. The Google sign-in client needs no change:
  it redirects to Supabase, not to the site.
- **`ALLOWED_ORIGINS`**: Amplify → app → **Hosting → Environment variables**. The AI function
  (`subnest-ai`) reads it when the backend is built, so it must list
  `https://www.subnest.ai`, `https://subnest.ai` and `https://main.d3nqg9e784lz97.amplifyapp.com`,
  comma-separated; then **Redeploy this version** on `main` so the function picks it up.
- A session belongs to one name: someone signed in on the Vercel address, the Amplify
  address or `subnest.ai` has to sign in again on `www.subnest.ai`.

## 5. How to confirm it worked

```bash
curl -s https://www.subnest.ai/version.json
```

```bash
curl -sL https://subnest.ai/version.json
```

Both should say `"host": "aws-amplify"` and the latest commit. Then in a browser: sign in on
`https://www.subnest.ai/app`, open Market, and ask the Assistant one question.

## 6. How to go back

Put back the two Vercel records in GoDaddy (and remove the root forwarding if you added it):

| Name | Type | Value | TTL |
|---|---|---|---|
| `@` | A | `216.198.79.1` | 600 seconds |
| `www` | CNAME | `d4e630ac4d70f4c7.vercel-dns-017.com` | 3600 seconds |

Leave the certificate validation CNAME in place. Visitors move back within the TTLs.

## 7. Leaving Vercel after a clean day on AWS

1. In Vercel: the project → **Settings → Git → Disconnect**, then remove the domains from the
   project (Settings → Domains).
2. Then paste this to me: *"Both subnest.ai names serve Amplify: remove vercel.json, api/ai.ts
   and everything only they use, make a missing AI address a clear error outside local
   development, take Vercel out of the README and comments, run typecheck, tests and build,
   push, and confirm the Amplify build."*
