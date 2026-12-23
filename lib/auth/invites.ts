import 'server-only';

import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { userInvites, users, type UserInvite } from '@/lib/db/schema';
import { asRole, type Role } from '@/lib/auth/roles';

/** How long an invite link stays usable. */
const INVITE_TTL_DAYS = 14;

/** Addresses are compared case-folded; people type their own however they like. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function newToken(): string {
  // 32 bytes of urlsafe base64 — long enough that guessing is not a concern,
  // short enough to paste into a chat message without wrapping.
  return randomBytes(32).toString('base64url');
}

export type InviteRejection =
  | 'missing'
  | 'unknown'
  | 'expired'
  | 'accepted'
  | 'revoked'
  | 'email_taken';

export const INVITE_REJECTION_MESSAGES: Record<InviteRejection, string> = {
  missing: 'An invite is needed to create an account. Ask an admin to send you one.',
  unknown: 'That invite link is not valid. Ask an admin to send you a new one.',
  expired: 'That invite has expired. Ask an admin to send you a new one.',
  accepted: 'That invite has already been used. Try signing in instead.',
  revoked: 'That invite was withdrawn. Ask an admin to send you a new one.',
  email_taken: 'An account with this email already exists. Try signing in instead.',
};

export interface ValidInvite {
  id: string;
  email: string;
  role: Role;
}

/**
 * Look an invite up by its token and say whether it can still be used.
 *
 * Returns the rejection reason rather than throwing so the sign-up page can
 * explain itself. The address on the invite is authoritative: the form shows it
 * read-only, so an invite meant for one person cannot be spent by another.
 */
export async function findUsableInvite(
  token: string | null | undefined,
): Promise<{ invite: ValidInvite } | { rejection: InviteRejection }> {
  if (!token) return { rejection: 'missing' };

  let row: UserInvite | undefined;
  try {
    const found = await db.select().from(userInvites).where(eq(userInvites.token, token)).limit(1);
    row = found[0];
  } catch (error) {
    console.error('Error reading invite:', error);
    return { rejection: 'unknown' };
  }

  if (!row) return { rejection: 'unknown' };
  if (row.revokedAt) return { rejection: 'revoked' };
  if (row.acceptedAt) return { rejection: 'accepted' };
  if (row.expiresAt.getTime() <= Date.now()) return { rejection: 'expired' };

  return { invite: { id: row.id, email: row.email, role: asRole(row.role) } };
}

/**
 * Mark an invite spent. Conditional on it still being open, so two people
 * submitting the same link at once cannot both get an account from it.
 */
export async function consumeInvite(inviteId: string): Promise<boolean> {
  const updated = await db
    .update(userInvites)
    .set({ acceptedAt: new Date() })
    .where(and(eq(userInvites.id, inviteId), isNull(userInvites.acceptedAt), isNull(userInvites.revokedAt)))
    .returning({ id: userInvites.id });
  return updated.length > 0;
}

export interface CreatedInvite {
  id: string;
  email: string;
  role: Role;
  token: string;
  expiresAt: Date;
}

/**
 * Create an invite, replacing any open one for the same address so a person
 * never holds two live links. Caller must have checked that the requester is
 * an admin.
 */
export async function createInvite(
  email: string,
  role: Role,
  invitedBy: string | null,
): Promise<{ invite: CreatedInvite } | { error: string }> {
  const addr = normalizeEmail(email);

  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${addr}`)
    .limit(1);
  if (existingUser.length > 0) {
    return { error: 'That email already has an account.' };
  }

  // Withdraw an earlier open invite first — the partial unique index allows
  // only one, and replacing it is what an admin re-inviting someone means.
  try {
    await db
      .update(userInvites)
      .set({ revokedAt: new Date() })
      .where(
        and(
          sql`lower(${userInvites.email}) = ${addr}`,
          isNull(userInvites.acceptedAt),
          isNull(userInvites.revokedAt),
        ),
      );
  } catch (error) {
    console.error('Error replacing earlier invite:', error);
    return { error: 'Could not create the invite. Has migration 026 been run?' };
  }

  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
  const token = newToken();

  try {
    const inserted = await db
      .insert(userInvites)
      .values({ email: addr, role, token, invitedBy, expiresAt })
      .returning();
    const row = inserted[0];
    if (!row) return { error: 'Could not create the invite. Please try again.' };
    return {
      invite: { id: row.id, email: row.email, role: asRole(row.role), token: row.token, expiresAt: row.expiresAt },
    };
  } catch (error) {
    console.error('Error creating invite:', error);
    return { error: 'Could not create the invite. Please try again.' };
  }
}

export interface PendingInvite {
  id: string;
  email: string;
  role: Role;
  token: string;
  invitedBy: string | null;
  createdAt: Date;
  expiresAt: Date;
  expired: boolean;
}

/**
 * Open invites, newest first, for the team page.
 *
 * Tolerates the table not existing yet: if this code reaches production before
 * migration 026 is run, the team page should still render rather than break for
 * every admin during that window.
 */
export async function listPendingInvites(): Promise<PendingInvite[]> {
  let rows: UserInvite[];
  try {
    rows = await db
      .select()
      .from(userInvites)
      .where(and(isNull(userInvites.acceptedAt), isNull(userInvites.revokedAt)))
      .orderBy(desc(userInvites.createdAt));
  } catch (error) {
    console.error('Error listing invites:', error);
    return [];
  }

  return rows.map(r => ({
    id: r.id,
    email: r.email,
    role: asRole(r.role),
    token: r.token,
    invitedBy: r.invitedBy,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    expired: r.expiresAt.getTime() <= Date.now(),
  }));
}

/** Withdraw an invite that has not been used. */
export async function revokeInvite(inviteId: string): Promise<boolean> {
  const updated = await db
    .update(userInvites)
    .set({ revokedAt: new Date() })
    .where(and(eq(userInvites.id, inviteId), isNull(userInvites.acceptedAt)))
    .returning({ id: userInvites.id });
  return updated.length > 0;
}
