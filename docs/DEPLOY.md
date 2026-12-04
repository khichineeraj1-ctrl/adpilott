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
  --allow-unauthenticated \
  --min-instances=0 --max-instances=1 \
  --set-env-vars=APP_URL=https://adpilot-756081421157.asia-south1.run.app,STORAGE_BUCKET=adpilot-516504-data,GOOGLE_ADS_CLIENT_ID=<client id>,ADMIN_EMAILS=adtrafixms@gmail.com \
  --set-secrets=DATA_ENCRYPTION_KEY=DATA_ENCRYPTION_KEY:latest,SESSION_SECRET=SESSION_SECRET:latest,GOOGLE_ADS_CLIENT_SECRET=GOOGLE_ADS_CLIENT_SECRET:latest,GOOGLE_ADS_DEVELOPER_TOKEN=GOOGLE_ADS_DEVELOPER_TOKEN:latest
```

- `--max-instances=1`: storage writes replace whole objects, so two instances could overwrite each other's changes.
  Raise it only after moving to a database with per-record writes.
- `APP_URL` must be the address users reach. Change it when the custom domain is live.
- `--allow-unauthenticated` makes the site reachable; sign-in is enforced by the app itself.

## After the first deploy

1. Add `<APP_URL>/api/google/callback` as an authorised redirect URI on the OAuth client "AdPilot Web".
2. Custom domain `adpilot.adtrafix.com`: Cloud Run domain mapping is not offered in asia-south1; use Firebase Hosting
   (free) or a load balancer, then update `APP_URL` and the redirect URI.
3. Google Auth Platform → Branding: home page `<APP_URL>/login`, privacy `<APP_URL>/privacy`, terms `<APP_URL>/terms`,
   authorised domain; then publish the app and submit verification for the Google Ads scope.
