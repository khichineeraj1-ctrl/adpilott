# Deploying AdPilot to Google Cloud

Project `adpilot-516504` (org adtrafix.com), region `asia-south1` (Mumbai).
Run gcloud as no-reply@adtrafix.com. If your shell's Python is too old for gcloud, prefix commands with
`CLOUDSDK_PYTHON=$HOME/.local/bin/python3.12`.

## Already set up (4 Dec 2026)

| Piece | Name |
|---|---|
| APIs | Cloud Run, Cloud Build, Artifact Registry, Secret Manager, Cloud Storage, IAM |
| Data bucket (private, public access blocked) | `gs://adpilot-516504-data` |
| Runtime service account (bucket + secret access only) | `adpilot-run@adpilot-516504.iam.gserviceaccount.com` |
| Secrets | `DATA_ENCRYPTION_KEY`, `SESSION_SECRET`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN` |

`DATA_ENCRYPTION_KEY` decrypts everything in the bucket. Never delete or disable its versions: without it the stored
users, tokens and data cannot be read.

## Deploy

From the repo root (builds in Cloud Build, no local Docker needed):

```bash
gcloud run deploy adpilot \
  --project=adpilot-516504 --region=asia-south1 --source=. \
  --service-account=adpilot-run@adpilot-516504.iam.gserviceaccount.com \
  --min-instances=0 --max-instances=1 \
  --set-env-vars=APP_URL=https://adpilot.adtrafix.com,STORAGE_BUCKET=adpilot-516504-data,GOOGLE_ADS_CLIENT_ID=<client id>,ADMIN_EMAILS=adtrafixms@gmail.com \
  --set-secrets=DATA_ENCRYPTION_KEY=DATA_ENCRYPTION_KEY:latest,SESSION_SECRET=SESSION_SECRET:latest,GOOGLE_ADS_CLIENT_SECRET=GOOGLE_ADS_CLIENT_SECRET:latest,GOOGLE_ADS_DEVELOPER_TOKEN=GOOGLE_ADS_DEVELOPER_TOKEN:latest
```

- `--max-instances=1`: storage writes replace whole objects, so two instances could overwrite each other's changes.
  Raise it only after moving to a database with per-record writes.
- `APP_URL` must be the address users reach. Change it when the custom domain is live.
- The org's "Domain restricted sharing" policy blocks `--allow-unauthenticated` (allUsers). The service instead has the
  invoker check turned off (`gcloud run services update adpilot --no-invoker-iam-check`), which survives redeploys.
  Sign-in is enforced by the app itself.

## Custom domain: adpilot.adtrafix.com

Cloud Run domain mapping is not offered in asia-south1, so Firebase Hosting (site `adpilot-516504`) sits in front and
forwards every path to the `adpilot` service. adtrafix.com's DNS is on Cloudflare (the main site is on Railway and is
unaffected). Records, both **DNS only** (grey cloud):

| Type | Name | Content |
|---|---|---|
| CNAME | `adpilot` | `adpilot-516504.web.app` |
| TXT | `_acme-challenge.adpilot` | value shown by Firebase Hosting → custom domains |

Firebase Hosting forwards only the cookie named `__session`, so everything the app keeps in the browser lives in that one
cookie (`src/lib/server/browser-cookie.ts`). Requests through Firebase time out after 60 seconds.

## After the first deploy

1. Authorised redirect URIs on the OAuth client "AdPilot Web": localhost, `https://adpilot.adtrafix.com/api/google/callback`
   and the run.app callback (all added 4 Dec 2026).
2. Once the domain serves HTTPS, set `APP_URL=https://adpilot.adtrafix.com` on the service.
3. Google Auth Platform → Branding: home page `<APP_URL>/login`, privacy `<APP_URL>/privacy`, terms `<APP_URL>/terms`,
   authorised domain; then publish the app and submit verification for the Google Ads scope.
