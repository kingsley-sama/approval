'use server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { users, type NewUser } from '@/lib/db/schema';
import { comparePasswords, hashPassword, setSession, getSession } from '@/lib/auth/session';
import { redirect } from 'next/navigation';
import { validatedAction } from '@/lib/auth/middleware';
import { consumeInvite, findUsableInvite, INVITE_REJECTION_MESSAGES } from '@/lib/auth/invites';
import { homePathFor } from '@/lib/auth/roles';
import { cookies } from 'next/headers';

function toAuthDbErrorMessage(error: unknown) {
  const rawMessage = error instanceof Error ? error.message : String(error);

  if (/relation\s+"?users"?\s+does not exist/i.test(rawMessage)) {
    return 'Authentication database is not initialized (missing users table). Run the SQL migration for users and try again.';
  }

  if (/password authentication failed|does not exist|ENOTFOUND|ECONNREFUSED|timeout/i.test(rawMessage)) {
    return 'Unable to connect to the authentication database right now. Please check POSTGRES_URL and try again.';
  }

  return 'Authentication service is temporarily unavailable. Please try again.';
}

// ---------------------------------------------------------------------------
// Sign In
// ---------------------------------------------------------------------------
const signInSchema = z.object({
  email: z.string().email().min(3).max(255),
  password: z.string().min(8).max(100),
});

export const signIn = validatedAction(signInSchema, async (data) => {
  const { email, password } = data;

  let result: Array<typeof users.$inferSelect> = [];
  try {
    result = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
  } catch (error) {
    return { error: toAuthDbErrorMessage(error), email };
  }

  if (result.length === 0) {
    return { error: 'Invalid email or password. Please try again.', email };
  }

  const foundUser = result[0];
  const isPasswordValid = await comparePasswords(password, foundUser.passwordHash);

  if (!isPasswordValid) {
    return { error: 'Invalid email or password. Please try again.', email };
  }

  await setSession(foundUser);
  // Straight to the area this role can actually open: a supplier bounced off
  // /projects would otherwise land on a page it is not allowed to see.
  redirect(homePathFor(foundUser.role));
});

// ---------------------------------------------------------------------------
// Sign Up
// ---------------------------------------------------------------------------
const signUpSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1).max(100).optional(),
  // An account can only be created from an invite an admin issued. The token
  // carries the role and the address, so neither is taken from the form.
  invite: z.string().min(1).optional(),
});

export const signUp = validatedAction(signUpSchema, async (data) => {
  const { password, name, invite: inviteToken } = data;

  // The invite decides both the address and the role. Anything the form says
  // about either is ignored, so a link meant for one person cannot be spent by
  // another and nobody can promote themselves by editing the payload.
  const checked = await findUsableInvite(inviteToken);
  if ('rejection' in checked) {
    return { error: INVITE_REJECTION_MESSAGES[checked.rejection], email: data.email };
  }
  const { invite } = checked;
  const email = invite.email;

  let existing: Array<typeof users.$inferSelect> = [];
  try {
    existing = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
  } catch (error) {
    return { error: toAuthDbErrorMessage(error), email };
  }

  if (existing.length > 0) {
    return { error: INVITE_REJECTION_MESSAGES.email_taken, email };
  }

  // Spend the invite before the account exists. If two submissions race, the
  // conditional update lets exactly one through; the loser is told the link is
  // used rather than quietly getting a second account.
  if (!(await consumeInvite(invite.id))) {
    return { error: INVITE_REJECTION_MESSAGES.accepted, email };
  }

  const passwordHash = await hashPassword(password);

  const newUser: NewUser = {
    email,
    passwordHash,
    name: name || null,
    role: invite.role,
  };

  let createdUser: typeof users.$inferSelect | undefined;
  try {
    const inserted = await db.insert(users).values(newUser).returning();
    createdUser = inserted[0];
  } catch (error) {
    return { error: toAuthDbErrorMessage(error), email };
  }

  if (!createdUser) {
    return { error: 'Failed to create account. Please try again.', email };
  }

  await setSession(createdUser);
  redirect(homePathFor(createdUser.role));
});

// ---------------------------------------------------------------------------
// Sign Out
// ---------------------------------------------------------------------------
export async function signOut() {
  (await cookies()).delete('session');
  redirect('/');
}

// ---------------------------------------------------------------------------
// Get Current User
// ---------------------------------------------------------------------------
export async function getUser(): Promise<typeof users.$inferSelect | null> {
  const session = await getSession();
  if (!session) return null;

  try {
    const result = await db
      .select()
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);

    return result[0] ?? null;
  } catch {
    return null;
  }
}