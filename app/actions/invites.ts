'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-user';
import {
  createInvite,
  listPendingInvites,
  revokeInvite,
  type PendingInvite,
} from '@/lib/auth/invites';
import { ASSIGNABLE_ROLES, type Role } from '@/lib/auth/roles';

/** The origin invite links are built against. */
function appOrigin(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://revision.exposeprofi.de').replace(/\/+$/, '');
}

// Not exported: every export of a 'use server' module must be an async
// action, and this is only ever needed inside this file.
function inviteUrl(token: string): string {
  return `${appOrigin()}/sign-up?invite=${encodeURIComponent(token)}`;
}

export interface InviteRow extends Omit<PendingInvite, 'createdAt' | 'expiresAt'> {
  createdAt: string;
  expiresAt: string;
  url: string;
}

export interface CreateInviteResult {
  success: boolean;
  invite?: InviteRow;
  error?: string;
}

/**
 * Issue an invite. Admin-only, and the role is checked against the list an
 * admin is allowed to hand out rather than taken on trust from the form —
 * `client` is reserved for share links and must not become a login.
 */
export async function createInviteAction(
  email: string,
  role: string,
): Promise<CreateInviteResult> {
  let invitedBy: string | null = null;
  try {
    const admin = await requireAdmin();
    invitedBy = admin.email ?? null;
  } catch {
    return { success: false, error: 'Only an admin can invite people.' };
  }

  const addr = (email ?? '').trim();
  if (!addr || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) {
    return { success: false, error: 'Enter a valid email address.' };
  }
  if (!ASSIGNABLE_ROLES.includes(role as Role)) {
    return { success: false, error: 'Pick a role for this person.' };
  }

  const result = await createInvite(addr, role as Role, invitedBy);
  if ('error' in result) return { success: false, error: result.error };

  revalidatePath('/projects/team');
  return {
    success: true,
    invite: {
      id: result.invite.id,
      email: result.invite.email,
      role: result.invite.role,
      token: result.invite.token,
      invitedBy,
      createdAt: new Date().toISOString(),
      expiresAt: result.invite.expiresAt.toISOString(),
      expired: false,
      url: inviteUrl(result.invite.token),
    },
  };
}

export async function listInvitesAction(): Promise<InviteRow[]> {
  try {
    await requireAdmin();
  } catch {
    return [];
  }
  const rows = await listPendingInvites();
  return rows.map(r => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    url: inviteUrl(r.token),
  }));
}

export async function revokeInviteAction(
  inviteId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    await requireAdmin();
  } catch {
    return { success: false, error: 'Only an admin can withdraw an invite.' };
  }
  if (!inviteId) return { success: false, error: 'Missing invite.' };

  const done = await revokeInvite(inviteId);
  if (!done) return { success: false, error: 'That invite was already used or withdrawn.' };

  revalidatePath('/projects/team');
  return { success: true };
}
