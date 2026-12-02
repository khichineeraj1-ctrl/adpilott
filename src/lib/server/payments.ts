import { randomBytes } from "node:crypto";
import { billingSummary, feeFor, PLANS, type PaymentMethod } from "../billing";
import { getTeam, getUser, getUsers, roleOf, updateUser, type Viewer } from "./auth";
import { userDataset } from "./google-ads";
import { callbackIsGenuine, chargeMandate, checkCharge, payuReady, preDebitNotice, registrationForm } from "./payu";
import { readJson, writeJson } from "./storage";

/**
 * Billing operations on top of PayU: registering a client's card or NACH
 * mandate, and collecting a month's fee against it. Collection is started by
 * an admin; there is no scheduler yet.
 */

export const gatewayReady = payuReady;

const SETUPS = "payu-setups";
const PAYMENTS = "payments";
const appUrl = () => process.env.APP_URL ?? "http://localhost:3000";

/** Charged once on PayU's page when the mandate is registered. */
const REGISTRATION_AMOUNT = 1;
/** Card mandates must be told about a debit this many days ahead (PayU asks for at least 48 hours). */
const NOTICE_DAYS = 3;

export interface Payment {
  txnid: string;
  userId: string;
  /** Billing month, YYYY-MM. */
  month: string;
  monthLabel: string;
  amount: number;
  /** notified: pre-debit notice sent, waiting for the debit date (cards only). */
  status: "notified" | "pending" | "captured" | "failed";
  debitDate?: string;
  at: string;
  reference?: string;
  message?: string;
}

interface Setup {
  txnid: string;
  userId: string;
  amount: number;
  cap: number;
}

/**
 * The most a single debit may be. Fixed for Intelligence. For Campaign Assist
 * the fee moves with spend, so the mandate allows headroom above the
 * projected fee; a month that exceeds it has to be collected another way.
 */
async function mandateCap(userId: string) {
  const user = await getUser(userId);
  if (user?.plan !== "managed") return 15_000;
  const ds = await userDataset(userId);
  const projected = ds ? (billingSummary("managed", ds.campaigns)?.projectedFee.amount ?? 0) : 0;
  return Math.min(1_000_000, Math.max(100_000, Math.ceil((projected * 1.5) / 50_000) * 50_000));
}

/** Begin mandate registration: returns the signed form the browser posts to PayU. */
export async function startSetup(viewer: Viewer, method: PaymentMethod, phone: string) {
  const user = await getUser(viewer.id);
  if (!user?.plan) throw new Error("Choose a plan first.");
  const txnid = `S${randomBytes(4).toString("hex")}${user.id}`.slice(0, 25);
  const cap = await mandateCap(user.id);
  const setups = (await readJson<Setup[]>(SETUPS)) ?? [];
  setups.push({ txnid, userId: user.id, amount: REGISTRATION_AMOUNT, cap });
  await writeJson(SETUPS, setups.slice(-200));
  await updateUser(user.id, { paymentMethod: method, paymentStatus: "pending", phone });
  return registrationForm({
    txnid,
    amount: REGISTRATION_AMOUNT,
    cap,
    name: user.name ?? user.email,
    email: user.email,
    phone,
    description: `AdPilot ${PLANS[user.plan].name} auto-pay setup`,
    callbackUrl: `${appUrl()}/api/billing/payu/callback`,
  });
}

/** Handle PayU's callback after the customer finishes (or abandons) registration. Returns whether the mandate is active. */
export async function completeSetup(fields: Record<string, string>) {
  if (!callbackIsGenuine(fields)) return { ok: false, reason: "signature" };
  const setups = (await readJson<Setup[]>(SETUPS)) ?? [];
  const setup = setups.find((s) => s.txnid === fields.txnid);
  // The amount must be the one we asked for, or the response belongs to something else.
  if (!setup || Number(fields.amount) !== setup.amount) return { ok: false, reason: "unknown" };
  await writeJson(SETUPS, setups.filter((s) => s.txnid !== setup.txnid));

  if (fields.status !== "success" || !fields.mihpayid) return { ok: false, reason: fields.error_Message || "declined" };
  await updateUser(setup.userId, {
    paymentStatus: "active",
    paymentMethod: (fields.mode ?? "").toUpperCase() === "CC" || (fields.mode ?? "").toUpperCase() === "DC" ? "card" : "nach",
    mandateId: fields.mihpayid,
    mandateCap: setup.cap,
  });
  return { ok: true as const };
}

async function allPayments() {
  return (await readJson<Payment[]>(PAYMENTS)) ?? [];
}

/** Payments the viewer may see: everyone's for an admin, their own for a client. Newest first. */
export async function paymentsFor(viewer: Viewer) {
  return (await allPayments()).filter((p) => viewer.role === "admin" || p.userId === viewer.id).reverse();
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Collect last month's fee from one client. Admin only.
 *
 * NACH: debits straight away. Card: the first call sends the bank's required
 * advance notice and sets a debit date; calling again on or after that date
 * makes the debit. A month that is already paid or in progress is refused, so
 * a double click cannot charge twice.
 */
export async function collect(viewer: Viewer, userId: string) {
  if (viewer.role !== "admin") throw new Error("Not allowed.");
  const users = await getUsers();
  const user = users.find((u) => u.id === userId);
  if (!user || roleOf(user, users, await getTeam()) !== "client") throw new Error("Unknown client.");
  if (!user.plan) throw new Error("This client has not chosen a plan.");
  if (user.paymentStatus !== "active" || !user.mandateId) throw new Error("This client has not finished setting up card or NACH auto-pay.");
  const ds = await userDataset(userId);
  const summary = ds && billingSummary(user.plan, ds.campaigns);
  if (!summary) throw new Error("No synced spend to bill on. Refresh this client's data first.");

  const amount = feeFor(user.plan, summary.previousSpend).amount;
  if (amount > (user.mandateCap ?? 0)) {
    throw new Error(`The fee is above the ₹${(user.mandateCap ?? 0).toLocaleString("en-IN")} limit the client authorised. Ask them to set up auto-pay again with a higher limit.`);
  }

  const payments = await allPayments();
  const forMonth = payments.filter((p) => p.userId === userId && p.month === summary.previousMonthKey);
  if (forMonth.some((p) => p.status === "captured")) throw new Error(`${summary.previousMonth} is already paid.`);
  if (forMonth.some((p) => p.status === "pending")) throw new Error(`A debit for ${summary.previousMonth} is still being processed.`);

  const invoice = `AP-${summary.previousMonthKey}-${userId.slice(0, 6)}`;
  const today = iso(new Date());
  let payment = forMonth.find((p) => p.status === "notified");

  if (user.paymentMethod === "card" && !payment) {
    const debit = new Date();
    debit.setUTCDate(debit.getUTCDate() + NOTICE_DAYS);
    payment = {
      txnid: `F${summary.previousMonthKey.replace("-", "")}${userId}${forMonth.length}`.slice(0, 25),
      userId,
      month: summary.previousMonthKey,
      monthLabel: summary.previousMonth,
      amount,
      status: "notified",
      debitDate: iso(debit),
      at: new Date().toISOString(),
    };
    await preDebitNotice({ mandateId: user.mandateId, amount, debitDate: payment.debitDate!, requestId: payment.txnid, invoice });
    await writeJson(PAYMENTS, [...payments, payment]);
    return payment;
  }
  if (payment && payment.debitDate! > today) throw new Error(`The bank has been notified. The debit can be made on or after ${payment.debitDate}.`);

  payment ??= {
    txnid: `F${summary.previousMonthKey.replace("-", "")}${userId}${forMonth.length}`.slice(0, 25),
    userId,
    month: summary.previousMonthKey,
    monthLabel: summary.previousMonth,
    amount,
    status: "pending",
    at: new Date().toISOString(),
  };
  // Record the attempt before calling PayU, so a crash mid-call cannot lead to a second debit.
  payment.status = "pending";
  await writeJson(PAYMENTS, [...payments.filter((p) => p.txnid !== payment!.txnid), payment]);

  const result = await chargeMandate({ mandateId: user.mandateId, amount: payment.amount, txnid: payment.txnid, email: user.email, phone: user.phone ?? "", invoice }).catch((e: Error) => ({
    // The request may or may not have reached PayU: leave it pending and let a status check settle it.
    status: "pending" as const,
    reference: undefined,
    message: `No answer from PayU (${e.message}). Check status before retrying.`,
  }));
  Object.assign(payment, { status: result.status, reference: result.reference, message: result.message, at: new Date().toISOString() });
  await writeJson(PAYMENTS, [...(await allPayments()).filter((p) => p.txnid !== payment!.txnid), payment]);
  return payment;
}

/** Ask PayU what happened to a pending debit. Admin only. */
export async function refreshPayment(viewer: Viewer, txnid: string) {
  if (viewer.role !== "admin") throw new Error("Not allowed.");
  const payments = await allPayments();
  const payment = payments.find((p) => p.txnid === txnid);
  if (!payment || payment.status !== "pending") throw new Error("Nothing to check.");
  payment.status = await checkCharge(txnid);
  await writeJson(PAYMENTS, payments);
  return payment;
}
