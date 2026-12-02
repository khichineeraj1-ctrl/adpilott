import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { PaymentMethod, Plan } from "../billing";
import { readJson, writeJson } from "./storage";

/**
 * Who is using the app. People sign in with Google; the same consent also
 * grants access to their Google Ads accounts, so signing up and connecting
 * are one step.
 *
 * - A **client** sees only the accounts their own Google login brought in.
 * - An **admin** (the agency) sees every client's accounts and can apply
 *   changes to them, using the access each client granted.
 */

/**
 * - admin: the agency's owners. Everything: all clients, billing, team.
 * - manager: a team member. Sees and optimises only the clients assigned to them.
 * - client: an advertiser. Sees only their own accounts.
 */
export type Role = "admin" | "manager" | "client";

export interface TeamMember {
  email: string;
  role: "admin" | "manager";
  /** Client logins (user ids) a manager looks after, or "all". Ignored for admins. */
  clients: string[] | "all";
  addedAt: string;
  addedBy: string;
}

export interface User {
  id: string;
  email: string;
  name?: string;
  /** Google refresh token: lets the app read and edit this person's Google Ads accounts. */
  refreshToken?: string;
  createdAt: string;
  lastSyncedAt?: string;
  /** Commercial plan, chosen at sign-up. Admins have none. */
  plan?: Plan;
  planSince?: string;
  /** How the client wants to pay. "pending" until the gateway confirms a card or mandate. */
  paymentMethod?: PaymentMethod;
  paymentStatus?: "pending" | "active";
  /** For payment notifications; PayU requires it. */
  phone?: string;
  /** PayU's id for the registered card or NACH mandate, and the most one debit may be. */
  mandateId?: string;
  mandateCap?: number;
}

export interface Viewer {
  id: string;
  email: string;
  name?: string;
  role: Role;
  plan?: Plan;
  /** For a manager: the client logins they may see. */
  assigned?: string[] | "all";
}

/** Whether a viewer may see data belonging to a given client login. */
export function canSee(viewer: Viewer, ownerId: string) {
  if (viewer.role === "admin") return true;
  if (viewer.role === "manager") return viewer.assigned === "all" || (viewer.assigned ?? []).includes(ownerId);
  return viewer.id === ownerId;
}

const USERS = "users";
const COOKIE = "adpilot_session";
const WEEK = 60 * 60 * 24 * 7;

export async function getUsers() {
  return (await readJson<User[]>(USERS)) ?? [];
}

export async function getUser(id: string) {
  return (await getUsers()).find((u) => u.id === id);
}

async function saveUser(user: User) {
  const users = await getUsers();
  const i = users.findIndex((u) => u.id === user.id);
  if (i >= 0) users[i] = user;
  else users.push(user);
  await writeJson(USERS, users);
}

export async function updateUser(id: string, patch: Partial<User>) {
  const user = await getUser(id);
  if (user) await saveUser({ ...user, ...patch });
}

/** Create the user on first sign-in, or refresh their name and token on later ones. */
export async function upsertUser(input: { email: string; name?: string; refreshToken?: string }) {
  const email = input.email.toLowerCase();
  const existing = (await getUsers()).find((u) => u.email === email);
  const user: User = {
    ...existing,
    id: existing?.id ?? randomBytes(8).toString("hex"),
    email,
    name: input.name ?? existing?.name,
    // Google only sends a refresh token when consent is shown; keep the old one otherwise.
    refreshToken: input.refreshToken ?? existing?.refreshToken,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    lastSyncedAt: existing?.lastSyncedAt,
  };
  await saveUser(user);
  return user;
}

// --- Team -----------------------------------------------------------------

const TEAM = "team";

/** Owners named in configuration. They cannot be removed from inside the app. */
export function ownerEmails() {
  return (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export async function getTeam() {
  return (await readJson<TeamMember[]>(TEAM)) ?? [];
}

export async function saveTeamMember(member: TeamMember) {
  const team = (await getTeam()).filter((m) => m.email !== member.email);
  await writeJson(TEAM, [...team, member]);
}

export async function removeTeamMember(email: string) {
  await writeJson(TEAM, (await getTeam()).filter((m) => m.email !== email));
}

/**
 * Who someone is. Owners come from ADMIN_EMAILS; other team members are added
 * in the Admin panel. If no owner is configured, the first person ever to
 * sign in is the admin, so a fresh install is usable straight away. Everyone
 * else is a client.
 */
export function roleOf(user: User, all: User[], team: TeamMember[]): Role {
  const owners = ownerEmails();
  if (owners.includes(user.email)) return "admin";
  const member = team.find((m) => m.email === user.email);
  if (member) return member.role;
  if (owners.length === 0) {
    const first = [...all].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (first?.id === user.id) return "admin";
  }
  return "client";
}

/** Whether an email may use the team sign-in. */
export async function isOnTeam(email: string) {
  const e = email.toLowerCase();
  if (ownerEmails().includes(e) || (await getTeam()).some((m) => m.email === e)) return true;
  // Fresh install with no owner configured: let the first person in.
  return ownerEmails().length === 0 && (await getUsers()).length === 0;
}

// --- Sessions: a signed cookie holding the user id ------------------------

/** The signing key. Taken from SESSION_SECRET, or generated once and kept with the app's data. */
async function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const stored = await readJson<{ value: string }>("session-secret");
  if (stored) return stored.value;
  const value = randomBytes(32).toString("hex");
  await writeJson("session-secret", { value });
  return value;
}

const sign = (payload: string, key: string) => createHmac("sha256", key).update(payload).digest("base64url");

export async function startSession(userId: string) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Math.floor(Date.now() / 1000) + WEEK })).toString("base64url");
  (await cookies()).set(COOKIE, `${payload}.${sign(payload, await secret())}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: WEEK,
    path: "/",
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/** The signed-in person, or null. */
export async function getViewer(): Promise<Viewer | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload, await secret()));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { uid: string; exp: number };
    if (exp < Date.now() / 1000) return null;
    const [users, team] = await Promise.all([getUsers(), getTeam()]);
    const user = users.find((u) => u.id === uid);
    if (!user) return null;
    const role = roleOf(user, users, team);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      plan: user.plan,
      assigned: role === "manager" ? (team.find((m) => m.email === user.email)?.clients ?? []) : undefined,
    };
  } catch {
    return null;
  }
}
