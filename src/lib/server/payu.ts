import { createHash } from "node:crypto";

/**
 * PayU India, recurring payments ("Standing Instructions").
 *
 * Card and bank details are entered on PayU's own hosted page; this app only
 * builds signed requests and reads signed results. Field names and hash
 * formulas follow docs.payu.in (Subscriptions > PayU Hosted Checkout, and the
 * Recurring Payment Transaction API), read in Dec 2026.
 *
 * NOT YET RUN AGAINST PAYU. Two things the docs leave open, to settle with
 * test credentials before going live:
 *   1. The registration hash: the hosted-checkout page and the eNACH page
 *      print different pipe counts before si_details. This uses the
 *      hosted-checkout one.
 *   2. Whether the callback hash for a mandate registration matches the
 *      standard reverse hash used here.
 */

const sha512 = (s: string) => createHash("sha512").update(s).digest("hex");

export function payuMissingEnv() {
  return ["PAYU_KEY", "PAYU_SALT"].filter((n) => !process.env[n]);
}
export const payuReady = () => payuMissingEnv().length === 0;

function cfg() {
  if (!payuReady()) throw new Error("PayU is not configured. Set PAYU_KEY and PAYU_SALT.");
  const live = process.env.PAYU_ENV === "production";
  return {
    key: process.env.PAYU_KEY!,
    salt: process.env.PAYU_SALT!,
    live,
    paymentUrl: live ? "https://secure.payu.in/_payment" : "https://test.payu.in/_payment",
    commandUrl: live ? "https://info.payu.in/merchant/postservice.php?form=2" : "https://test.payu.in/merchant/postservice.php?form=2",
  };
}

export const payuMode = () => (process.env.PAYU_ENV === "production" ? "live" : "test");

const amountString = (n: number) => n.toFixed(2);
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The form to post to PayU to register a mandate. The customer is charged
 * `amount` once on that page and authorises later debits of up to `cap`.
 */
export function registrationForm(input: {
  txnid: string;
  amount: number;
  cap: number;
  name: string;
  email: string;
  phone: string;
  description: string;
  callbackUrl: string;
}): { action: string; fields: Record<string, string> } {
  const { key, salt, paymentUrl } = cfg();
  const start = new Date();
  const end = new Date(start);
  end.setUTCFullYear(end.getUTCFullYear() + 10);
  const si_details = JSON.stringify({
    billingAmount: amountString(input.cap), // the most a single debit may be
    billingCurrency: "INR",
    billingCycle: "MONTHLY",
    billingInterval: 1,
    paymentStartDate: day(start),
    paymentEndDate: day(end),
  });
  const amount = amountString(input.amount);
  const firstname = input.name.split(" ")[0].slice(0, 60) || "Customer";
  // key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||si_details|SALT
  const hash = sha512([key, input.txnid, amount, input.description, firstname, input.email, "", "", "", "", "", "", "", "", "", "", si_details, salt].join("|"));
  return {
    action: paymentUrl,
    fields: {
      key,
      txnid: input.txnid,
      amount,
      productinfo: input.description,
      firstname,
      email: input.email,
      phone: input.phone,
      surl: input.callbackUrl,
      furl: input.callbackUrl,
      api_version: "7",
      si: "1",
      si_details,
      hash,
    },
  };
}

/** Check that a callback really came from PayU and was not altered. */
export function callbackIsGenuine(f: Record<string, string>) {
  const { key, salt } = cfg();
  const parts = [salt, f.status ?? "", "", "", "", "", "", f.udf5 ?? "", f.udf4 ?? "", f.udf3 ?? "", f.udf2 ?? "", f.udf1 ?? "", f.email ?? "", f.firstname ?? "", f.productinfo ?? "", f.amount ?? "", f.txnid ?? "", key];
  const expected = sha512((f.additionalCharges ? [f.additionalCharges, ...parts] : parts).join("|"));
  return Boolean(f.hash) && expected === f.hash.toLowerCase();
}

/** Call one of PayU's server-to-server commands. */
async function command<T>(name: string, var1: string): Promise<T> {
  const { key, salt, commandUrl } = cfg();
  const res = await fetch(commandUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ key, command: name, var1, hash: sha512(`${key}|${name}|${var1}|${salt}`) }),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`PayU returned an unreadable response (${res.status}).`);
  }
}

export type ChargeStatus = "captured" | "pending" | "failed";

function readStatus(raw: string | undefined): ChargeStatus {
  const s = (raw ?? "").toLowerCase();
  if (s === "captured" || s === "success") return "captured";
  if (s === "pending" || s.startsWith("in")) return "pending"; // "in-progress" / "in progress"
  return "failed";
}

/** Debit a registered mandate. NACH debits usually come back "pending" and settle within two working days. */
export async function chargeMandate(input: { mandateId: string; amount: number; txnid: string; email: string; phone: string; invoice: string }) {
  const var1 = JSON.stringify({
    authpayuid: input.mandateId,
    amount: amountString(input.amount),
    txnid: input.txnid,
    phone: input.phone,
    email: input.email,
    invoiceDisplayNumber: input.invoice,
  });
  const res = await command<{ status?: number; message?: string; msg?: string; details?: Record<string, { status?: string; field9?: string; payuid?: string }> }>("si_transaction", var1);
  const detail = res.details?.[input.txnid];
  if (!detail) return { status: "failed" as ChargeStatus, reference: undefined, message: res.message ?? res.msg ?? "PayU did not accept the request." };
  return { status: readStatus(detail.status), reference: detail.payuid, message: detail.field9 };
}

/**
 * Tell the customer's bank a debit is coming. Required for card mandates at
 * least 48 hours before the debit; not needed for NACH.
 */
export async function preDebitNotice(input: { mandateId: string; amount: number; debitDate: string; requestId: string; invoice: string }) {
  const var1 = JSON.stringify({
    authPayuId: input.mandateId,
    requestId: input.requestId,
    debitDate: input.debitDate,
    amount: amountString(input.amount),
    invoiceDisplayNumber: input.invoice,
  });
  const res = await command<{ status?: number; message?: string }>("pre_debit_SI", var1);
  if (res.status !== 1) throw new Error(res.message ?? "PayU rejected the pre-debit notice.");
}

/**
 * Look up where a pending debit ended up. The response shape here is from
 * PayU's general verify_payment command and was not confirmed for mandate
 * debits; treat an unrecognised answer as "still pending".
 */
export async function checkCharge(txnid: string): Promise<ChargeStatus> {
  const res = await command<{ transaction_details?: Record<string, { status?: string; unmappedstatus?: string }> }>("verify_payment", txnid);
  const t = res.transaction_details?.[txnid];
  if (!t) return "pending";
  if (t.status === "success" || t.unmappedstatus === "captured") return "captured";
  if (t.status === "failure") return "failed";
  return "pending";
}
