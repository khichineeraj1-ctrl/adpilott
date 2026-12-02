# AdPilot

A workspace for agencies and in-house teams managing Google Ads and Meta Ads across many clients. It shows every client in one place and tells you what a senior performance marketer would change next, and why.

**Status: prototype.** It runs on sample data (six fictional clients from `src/lib/data.ts`) until you connect Google Ads; after a sync it shows your real accounts instead. Meta Ads is not connected yet.

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## Onboarding clients with Google sign-in

Once the platform is registered with Google (one-time, below), onboarding a client is one step for them:

1. You send the client the sign-up link shown on **Connections** (`/login`).
2. They click **Continue with Google** and approve access with the Google account they use for Google Ads.
3. Their accounts are imported automatically (last 90 days), and they land on their own dashboard.

After that:

- **The client** sees only the accounts their login brought in: performance, recommendations, and an **Activity** page listing every change applied to their accounts (what, from → to, why, who, when). They cannot apply changes.
- **An admin** sees every client's accounts together and can apply changes. Changes are made with the access the client granted, so you do not need to be added to their Google Ads account. Admins can also refresh a client's data from Connections.

### Team logins

| Role | Sees | Can do |
|---|---|---|
| **Admin** | Every client, billing, the team | Everything, including collecting fees and managing the team |
| **Manager** | Only the clients assigned to them (or all, if you choose) | View, apply recommendations and refresh data for those clients. No billing, no team, no Admin panel. |
| **Client** | Their own accounts | View; apply only on the Intelligence plan |

The owner is the email in `ADMIN_EMAILS` (if unset, the first person to sign in). Everyone else is added in **Admin → Team**: enter their Google email, choose Admin or Manager, and tick the clients a manager looks after.

Team members sign in from the login page with **Team member? Sign in here**. It uses their Google account for identity only and does not ask for Google Ads access; anyone not on the team is refused. No invitation email is sent, so tell them once they are added. Removing someone takes effect on their next page load.

## Commercials

Clients choose a plan right after signing in (the numbers live in `src/lib/billing.ts`):

| Plan | Price per month | Who applies changes |
|---|---|---|
| **Campaign Assist** | 10% of ad spend, minimum ₹50,000 | Your team (admins). The client is read-only and follows along in Activity. |
| **Intelligence** | ₹10,000 fixed | The client, on their own accounts. |

- **Billing** shows a client their plan, this month's estimated charge with the working (spend so far, projected spend, 10% vs the minimum) and last month's charge. Admins see every client's plan, projected and last-month fees, and can change a client's plan.
- Fees are worked out per calendar month on the synced ad spend of the accounts that client login brought in, before tax, with no proration for a part month.
- **Payments go through PayU** (set `PAYU_KEY` and `PAYU_SALT`; leave `PAYU_ENV` unset for PayU's test environment). Until those are set, a client's card/NACH choice is just saved as "details pending" and nothing is charged.

### How payment works

1. **Client sets up auto-pay.** On Billing they enter a mobile number and choose card or NACH. The app posts a signed request to PayU's hosted page, where they enter card or bank details and authorise a monthly debit up to a limit. Those details never reach this app. Setting up charges ₹1 once.
2. **PayU posts back** to `/api/billing/payu/callback`. The result is accepted only if its signature and transaction id check out; then the mandate id is stored and auto-pay shows as active.
3. **An admin collects last month's fee** from the Billing table. NACH debits straight away (usually "Processing" for up to two working days; use **Check status**). Cards need a bank notice first: the first click sends it, and the debit can be made three days later.

Safeguards: a month already paid or in progress cannot be charged again; a fee above the limit the client authorised is refused; only admins can collect.

The debit limit a client authorises is ₹15,000 on Intelligence, and on Campaign Assist 1.5× the projected fee rounded up to ₹50,000 (at least ₹1,00,000, at most ₹10,00,000).

**Not yet run against PayU.** Request signing is checked against an independent calculation and the callback is tested with genuine, tampered and replayed signatures, but no request has gone to PayU. Before going live, verify with PayU test credentials: (1) the registration hash, where PayU's own docs disagree on the format; (2) that the callback signature for a mandate matches the standard one used here; (3) the status-check response for mandate debits. Details are in the header of `src/lib/server/payu.ts`.

Not built: a scheduled monthly charge run (collection is a button), invoices and GST, refunds, cancelling a mandate from the app, and handling PayU's webhooks for bank-side cancellations.

### One-time platform setup (you, not your clients)

Set these in `.env.local` (copy `.env.example`):

1. **OAuth client** — Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID → *Web application*. Add `http://localhost:3000/api/google/callback` as an authorised redirect URI (use your real domain and set `APP_URL` when hosted), and enable the Google Ads API for the project.
2. **Developer token** — in a Google Ads *manager* account: Admin → API Center. One token serves all clients.
3. **`ADMIN_EMAILS`** — your team's Google emails, comma-separated.

Two Google approvals decide who can actually sign up:

- **OAuth consent screen.** Google Ads access is a sensitive scope. Until Google verifies your app, only people you add as *test users* (up to 100) can sign in, and they see an "unverified app" warning. Verification needs a privacy policy, a domain you own and a short review.
- **Developer token access level.** A new token has *test* access and works only on test accounts. Apply for *Basic* access to read and edit real client accounts.

What the sync reads (read-only): campaigns, budgets, bid strategies and targets, daily cost / impressions / clicks / conversions / conversion value, search impression share lost to budget and rank, search terms, and keyword quality scores.

### Applying changes from the app

Every recommendation lists its exact changes (which setting or item, from what, to what). On a synced Google Ads campaign, four kinds can be applied without leaving the app:

| Change | What is sent to Google Ads |
|---|---|
| Daily budget | Update the campaign's budget amount |
| Target ROAS / target CPA | Update the target on the campaign's bid strategy |
| Negative keyword | Add a phrase-match negative at campaign level |
| Pause keyword | Set the keyword's status to paused |

Tick the changes you want, click **Apply to Google Ads**, and confirm. Safeguards: the server rebuilds the recommendation from synced data and applies only what it recommended (the browser cannot send its own values); every change is sent to Google as a validate-only dry run first and nothing is written unless all pass; a budget of zero or more than double the current one is refused; each applied change is appended to `.data/change-log.json`.

Not applicable from the app: campaigns on a shared budget or a portfolio bid strategy, brand exclusions, creative, ad set structure, and anything on Meta. Those show as "By hand". There is no undo button; revert in Google Ads.

Known limits of the Google connection:

- **Not yet run against a real account.** The report mapping is tested with fixture rows; the live API calls, including the ones that apply changes, need your credentials to verify. Try the first apply on a low-stakes campaign.
- Amounts are displayed with a ₹ symbol whatever the account currency.
- Campaign objective is inferred from bidding and results (see `inferObjective`), and monthly budget defaults to daily budgets × 30.4. Neither is editable in the UI yet.
- PMax brand share is not available from the API, so that recommendation only fires on sample data.
- Users, Google tokens, synced data and the change log are stored unencrypted as JSON files in `.data/` (git-ignored). Fine on your own machine; a hosted product needs a database and encrypted tokens before real clients sign up.
- Sync is manual; there is no scheduled refresh.

## What is in it

| Screen | Path | Purpose |
|---|---|---|
| All clients | `/` | Portfolio totals, per-client health, budget pacing, and the five most urgent actions |
| Client | `/clients/[id]` | Google vs Meta performance, monthly budget pacing, platform mix, campaigns |
| Campaign | `/clients/[id]/campaigns/[id]` | Objective-specific scorecards, this period vs previous, recommendations, health checks |
| Recommendations | `/recommendations` | Every action across clients, filterable, with apply / dismiss |
| Connections | `/connections` | Client sign-up link, who has signed up, import and refresh accounts |
| Activity | `/activity` | Every change applied to an account from the app |
| Admin | `/admin` | Admins only: setup checklist, every client login with plan, health, fees and auto-pay, team, recent changes |
| Billing | `/billing` | Plan, monthly charge, payment method; admin billing overview |
| Sign in | `/login` | Continue with Google |

## How recommendations work

`src/lib/recommendations.ts` is a rule engine. Each rule starts from the campaign's objective (sales, leads, traffic, awareness) and platform, and returns a diagnosis, the reasoning, ordered steps, what to watch afterwards, an estimated impact, confidence and effort.

It checks, in this order:

1. **Measurement** — if conversions have stopped recording, nothing else on that campaign is trusted.
2. **Budget** — profitable campaigns capped by budget; month-end over/underspend; shifting budget between campaigns.
3. **Bidding** — tROAS/tCPA targets that throttle delivery; sustained misses against target.
4. **Structure** — fragmented Meta ad sets stuck in learning; PMax taking credit for brand searches.
5. **Creative** — fatigue (frequency up, CTR down), too few creatives, weak video hooks.
6. **Audience & quality** — lead quality vs lead cost, awareness frequency too high or too low.
7. **Search hygiene & landing pages** — wasted search terms, quality score, clicks that never load the page.

Thresholds are written inline next to each rule so they are easy to tune.

## Where things live

- `src/lib/types.ts` — data model (clients, campaigns, signals, recommendations)
- `src/lib/data.ts` — sample data and the `Dataset` shape
- `src/lib/server/google-ads.ts` — Google sign-in, account discovery, sync and report mapping
- `src/lib/server/auth.ts` — users, roles and sessions
- `src/lib/billing.ts` — plans and fee calculation
- `src/lib/server/payu.ts`, `payments.ts` — PayU requests, mandate setup and fee collection
- `src/lib/server/storage.ts` — local JSON storage under `.data/`
- `src/app/api/google/*` — connect, callback, accounts, sync, apply, disconnect routes
- `src/lib/apply.ts` — which changes can be applied from the app
- `src/lib/metrics.ts` — aggregation, derived metrics, formatting, pacing
- `src/lib/recommendations.ts` — the rule engine
- `src/lib/diagnostics.ts` — per-campaign health checks
- `src/lib/store.ts` — date range and applied/dismissed state (browser localStorage for now)
- `src/components/` — sidebar, performance chart, campaign table, recommendation card

## Not built yet

- Meta Marketing API connection
- Scheduled sync, and editing a client's budget, objective and name
- Team invitation emails, and a per-person audit of who viewed what
- A database — applied/dismissed state is stored in the browser only
- Applying changes on Meta, and Google changes beyond budgets, targets, negatives and keyword pauses
- Undo for applied changes, and a screen for the change log
- Client-facing reports and alerts
