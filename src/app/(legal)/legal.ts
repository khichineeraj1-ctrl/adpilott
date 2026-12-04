/** Who operates AdPilot, shown on the public legal pages. Confirm before going live. */
export const LEGAL = {
  company: "Adtrafix Media Solutions",
  product: "AdPilot",
  // Must be a mailbox someone reads: Google's app review and users will write here.
  contactEmail: "support@adtrafix.com",
  updated: "4 December 2026",
};

export const contact = () => LEGAL.contactEmail || "the contact address shown on this page once published";
