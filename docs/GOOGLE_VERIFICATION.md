# Google OAuth verification for AdPilot

Project `adpilot-516504`, OAuth client "AdPilot Web". Status on 4 Dec 2026: Branding and Data access filled in, app published
(**In production**, unverified: users see the "unverified app" warning, capped at 100 users).

## Already set in the console

| Setting | Value |
|---|---|
| App name | AdPilot |
| User support email | conversation@adtrafix.com |
| Home page | https://adpilot.adtrafix.com/login |
| Privacy policy | https://adpilot.adtrafix.com/privacy |
| Terms of service | https://adpilot.adtrafix.com/terms |
| Authorised domain | adtrafix.com |
| Redirect URIs | https://adpilot.adtrafix.com/api/google/callback, http://localhost:3000/api/google/callback |
| Non-sensitive scopes | openid, userinfo.email, userinfo.profile |
| Sensitive scope | https://www.googleapis.com/auth/adwords (sensitive, not restricted: no security assessment) |

## Before submitting

1. ~~Verify adtrafix.com in Search Console as no-reply@adtrafix.com~~ Done 4 Dec 2026 (DNS TXT
   `google-site-verification=JAutBuOhV-m0s45nHq9ZcSbCWYfCStw7s3huY1SVx_o` on adtrafix.com). **Never delete that record**,
   or no-reply loses verified ownership and the OAuth verification can be revoked.
2. ~~**Support email**~~ Done 4 Dec 2026: `conversation@adtrafix.com`. That account has the OAuth Config Editor role on
   the project (needed so it could select itself); keep it, or the support email may have to be changed again.
3. ~~**Publish the app**~~ Done 4 Dec 2026. Until verified, users outside the test list see an "unverified app"
   warning and sign-ins are capped at 100 users.
4. ~~**Verify branding**~~ Done 4 Dec 2026: verified and published; the consent screen now shows AdPilot. The Verification centre won't accept the data-access
   (adwords scope) request until branding is verified.
5. ~~Record the demo video~~ Done: `~/Desktop/AdPilot demo/AdPilot-Google-verification-demo.mp4`. **Upload to YouTube as
   *Unlisted*.**
6. Submit from Verification centre → Data access → Prepare for verification, with the text below.

## Scope justification (paste into the form)

> AdPilot is a Google Ads management tool operated by Adtrafix Media Solutions, a digital marketing agency. Advertisers
> sign in with Google and grant access to their Google Ads accounts. AdPilot uses the Google Ads API
> (https://www.googleapis.com/auth/adwords) to:
>
> 1. Read the advertiser's accessible Google Ads accounts and the last 90 days of campaign performance (spend, clicks,
>    impressions, conversions, impression share, budgets and bidding settings) to show a performance dashboard.
> 2. Generate optimisation recommendations (budget changes, bidding targets, negative keywords, pausing poor keywords).
> 3. Apply a recommendation to the advertiser's Google Ads account only when the advertiser or their assigned account
>    manager explicitly clicks Apply. Every change is first validated with the API's validate-only mode and then logged
>    with what changed, from what to what, by whom and when.
>
> There is no narrower scope: the Google Ads API only offers the adwords scope, and both reading reports and applying
> changes need it. Data is used only to provide these features to the user, stored encrypted, never sold or used for
> advertising, and deleted when the user disconnects or asks for deletion. openid/email/profile are used only to identify
> the signed-in user.

## Demo video script (2–4 minutes, English, show the browser address bar throughout)

1. Open https://adpilot.adtrafix.com/login. Show the privacy policy and terms links at the bottom.
2. Click **Continue with Google**. On Google's consent screen, show the app name "AdPilot" and the Google Ads permission,
   with the client ID visible in the URL (`client_id=756081421157-...`). Click Allow.
3. Pick a plan on Billing (new account), then on **Connections** import a Google Ads account. Show the campaigns and
   performance data that were read.
4. Open a recommendation and click **Apply**. Show the change in the activity log and the same change in the Google Ads
   interface (ads.google.com).
5. Show **Disconnect** on Connections, and mention revoking access at myaccount.google.com/permissions.
