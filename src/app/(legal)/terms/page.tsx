import type { Metadata } from "next";
import { LEGAL, contact } from "../legal";

export const metadata: Metadata = { title: "Terms of service — AdPilot" };

export default function TermsPage() {
  const { company, product, updated } = LEGAL;
  return (
    <>
      <h1>Terms of service</h1>
      <p className="text-ink-2">Last updated {updated}</p>
      <p>
        These terms govern your use of {product}, operated by {company}. By signing in you agree to them. If you use {product} for
        a business, you confirm you are authorised to accept these terms on its behalf.
      </p>

      <h2>The service</h2>
      <p>
        {product} connects to Google Ads accounts you authorise, shows their performance, recommends changes and, where you
        choose, applies those changes. Recommendations are based on your accounts’ data and our rules; they are not a guarantee
        of results.
      </p>

      <h2>Your accounts and spend</h2>
      <ul>
        <li>You must only connect Google Ads accounts you are authorised to manage.</li>
        <li>
          You remain responsible for your advertising accounts, their spend and compliance with Google’s policies. Changes
          applied from {product} take effect in your Google Ads account and can affect spend.
        </li>
        <li>You can disconnect at any time and revoke access from your Google account.</li>
      </ul>

      <h2>Plans and fees</h2>
      <ul>
        <li><strong>Campaign Assist:</strong> our team optimises your campaigns; the fee is 10% of ad spend, with a monthly minimum shown on the Billing page.</li>
        <li><strong>Intelligence:</strong> you apply recommendations yourself; a fixed monthly fee shown on the Billing page.</li>
        <li>Fees, taxes and payment timing are shown on the Billing page before you pay. Payments are processed by PayU.</li>
      </ul>

      <h2>Acceptable use</h2>
      <p>
        Do not misuse {product}: no attempts to access others’ data, disrupt the service, or use it in breach of law or Google’s
        terms.
      </p>

      <h2>Liability</h2>
      <p>
        {product} is provided as is. To the extent the law allows, {company} is not liable for indirect or consequential losses,
        including lost profits or advertising performance, and our total liability is limited to the fees you paid us in the
        three months before the claim.
      </p>

      <h2>Changes and termination</h2>
      <p>
        We may update these terms and will post changes on this page. You may stop using {product} at any time; we may suspend
        access for breach of these terms.
      </p>

      <h2>Contact</h2>
      <p>Questions about these terms: {contact()}.</p>
    </>
  );
}
