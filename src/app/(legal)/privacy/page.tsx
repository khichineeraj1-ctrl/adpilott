import type { Metadata } from "next";
import { LEGAL, contact } from "../legal";

export const metadata: Metadata = { title: "Privacy policy — AdPilot" };

export default function PrivacyPage() {
  const { company, product, updated } = LEGAL;
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="text-ink-2">Last updated {updated}</p>
      <p>
        {product} is operated by {company} (“we”, “us”). {product} helps advertisers and their account managers see Google Ads
        performance across accounts, get recommendations, and apply changes. This policy explains what we collect, why, and the
        choices you have.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Your Google account basics:</strong> your name and email address, to identify you when you sign in.</li>
        <li>
          <strong>Google Ads access:</strong> when you sign in with Google and grant the Google Ads permission, Google gives us a
          token that lets {product} read your Google Ads accounts and make changes to them. We store this token encrypted.
        </li>
        <li>
          <strong>Google Ads data:</strong> the accounts you choose to import, and for them the last 90 days of campaign settings
          and performance (spend, impressions, clicks, conversions, budgets, bidding targets, search terms and keywords).
        </li>
        <li><strong>A log of changes</strong> applied from {product}: what changed, from what to what, why, who applied it and when.</li>
        <li>
          <strong>Billing details:</strong> your chosen plan and the status of payments. Card and bank details are entered on our
          payment provider’s (PayU) pages and are not stored by us.
        </li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To show your accounts’ performance, budget pacing and health in {product}.</li>
        <li>To generate recommendations for your campaigns.</li>
        <li>
          To apply changes to your Google Ads campaigns (budgets, bidding targets, negative keywords, keyword pauses) only when you,
          or an account manager you work with, chooses to apply them. Every applied change is logged and shown to you.
        </li>
        <li>To bill for the plan you choose.</li>
      </ul>
      <p>We do not sell your data, use it for advertising, or share it with anyone except as described here.</p>

      <h2>Google API data</h2>
      <p>
        {product}’s use and transfer of information received from Google APIs adheres to the{" "}
        <a className="text-brand hover:underline" href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. Google Ads data is used only to provide the features above to you. It is not
        used to build or improve general AI or machine-learning models, not transferred to others except as needed to run the
        service or as required by law, and not read by people except with your permission, for security, or as required by law.
      </p>

      <h2>Who can see your data</h2>
      <ul>
        <li>You, for the accounts your own Google login brought in.</li>
        <li>Our team members who manage your accounts, to the extent you have engaged us to do so.</li>
        <li>
          Service providers that run {product} for us: Google Cloud (hosting and encrypted storage) and PayU (payments). They
          process data only on our instructions.
        </li>
      </ul>

      <h2>Storage and security</h2>
      <p>
        Data is stored on Google Cloud. Google access tokens and stored account data are encrypted at rest. Access to production
        systems is limited to the people who operate {product}.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>
          <strong>Disconnect:</strong> use Disconnect on the Connections page to remove your imported Google Ads data from{" "}
          {product} and sign out.
        </li>
        <li>
          <strong>Revoke access:</strong> you can remove {product}’s access to your Google account at any time at{" "}
          <a className="text-brand hover:underline" href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.
        </li>
        <li><strong>Deletion:</strong> to have your account and all associated data deleted, write to {contact()}.</li>
      </ul>

      <h2>Retention</h2>
      <p>
        We keep your data while your account is active. When you disconnect or ask us to delete your account, we delete your
        imported data and tokens; billing records are kept as long as the law requires.
      </p>

      <h2>Changes and contact</h2>
      <p>
        We will post any change to this policy on this page and update the date above. Questions or requests: {contact()}.
      </p>
    </>
  );
}
