import { Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft } from 'lucide-react';
import { Login } from '../login';
import { findUsableInvite, INVITE_REJECTION_MESSAGES } from '@/lib/auth/invites';
import { ROLE_LABELS } from '@/lib/auth/roles';

interface SignUpPageProps {
  searchParams: Promise<{ invite?: string }>;
}

/**
 * Sign-up is invite-only. The token is checked here, before the form is drawn,
 * so someone without a valid invite is told why instead of filling in a form
 * that cannot succeed — and so the email field can be filled in and locked from
 * the invite rather than typed.
 */
export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const { invite: token } = await searchParams;
  const checked = await findUsableInvite(token);

  if ('rejection' in checked) {
    return (
      <div className="min-h-[100dvh] bg-background flex items-center justify-center px-4">
        <Link
          href="/"
          className="group absolute top-5 left-5 inline-flex items-center gap-1.5 pl-2 pr-3.5 py-2 rounded-full text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors font-body"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          Back to homepage
        </Link>
        <div className="w-full max-w-sm text-center">
          <div className="w-12 h-12 flex items-center justify-center mx-auto mb-5 overflow-hidden">
            <Image src="/logo.png" alt="Company logo" width={48} height={48} className="object-contain h-full w-full" />
          </div>
          <h1 className="font-display text-2xl font-bold text-foreground mb-2 tracking-tight">
            Invite needed
          </h1>
          <p className="text-muted-foreground font-body text-sm mb-8">
            {INVITE_REJECTION_MESSAGES[checked.rejection]}
          </p>
          <Link
            href="/sign-in"
            className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 font-body"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <Suspense>
      <Login
        mode="signup"
        invite={{
          token: token!,
          email: checked.invite.email,
          roleLabel: ROLE_LABELS[checked.invite.role],
        }}
      />
    </Suspense>
  );
}
