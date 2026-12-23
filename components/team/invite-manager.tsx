'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Loader2, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfirm } from '@/components/confirm-dialog';
import {
  createInviteAction,
  listInvitesAction,
  revokeInviteAction,
  type InviteRow,
} from '@/app/actions/invites';
import { ASSIGNABLE_ROLES, ROLE_HINTS, ROLE_LABELS, type Role } from '@/lib/auth/roles';

/**
 * Issue and withdraw sign-up invites.
 *
 * There is no mail service wired into this app, so an invite is a link the
 * admin copies and sends however they already talk to the person. That is also
 * why the link is shown once it exists and stays listed until it is used — an
 * invite you cannot read again is an invite you cannot deliver.
 */
export default function InviteManager() {
  const confirm = useConfirm();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const rows = await listInvitesAction();
    setInvites(rows);
    setIsLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    setIsCreating(true);
    setError(null);
    const result = await createInviteAction(email, role);
    setIsCreating(false);
    if (!result.success || !result.invite) {
      setError(result.error ?? 'Could not create the invite.');
      return;
    }
    setEmail('');
    await load();
    // Put the new link on the clipboard straight away: the next thing the
    // admin does is paste it to the person they just invited.
    await copy(result.invite.url, result.invite.id);
  };

  const copy = async (url: string, id: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* clipboard blocked */ }
      document.body.removeChild(ta);
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1800);
  };

  const handleRevoke = async (invite: InviteRow) => {
    const ok = await confirm({
      title: 'Withdraw this invite?',
      description: `The link sent to ${invite.email} will stop working. You can always send a new one.`,
      confirmText: 'Withdraw',
      cancelText: 'Keep',
      destructive: true,
    });
    if (!ok) return;
    const result = await revokeInviteAction(invite.id);
    if (!result.success) {
      setError(result.error ?? 'Could not withdraw the invite.');
      return;
    }
    await load();
  };

  return (
    <div className="border border-border rounded-xl p-5 bg-card mb-6 space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Invite someone</h2>
        <p className="text-xs text-muted-foreground mt-1">
          Accounts can only be created from an invite. Pick the role here — it is fixed into the
          link, so the person cannot choose their own. Links last 14 days.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          type="email"
          placeholder="person@example.com"
          value={email}
          onChange={e => { setEmail(e.target.value); setError(null); }}
          onKeyDown={e => { if (e.key === 'Enter' && email.trim()) void handleCreate(); }}
          className="max-w-xs h-9 text-sm"
        />
        <Select value={role} onValueChange={v => setRole(v as Role)}>
          <SelectTrigger className="h-9 w-[200px] text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ASSIGNABLE_ROLES.map(r => (
              <SelectItem key={r} value={r} className="text-sm">
                {ROLE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          onClick={() => void handleCreate()}
          disabled={isCreating || !email.trim()}
          className="h-9 text-xs"
        >
          {isCreating
            ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            : <Link2 className="h-3.5 w-3.5 mr-1.5" />}
          Create invite link
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">{ROLE_HINTS[role]}</p>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {!isLoading && invites.length > 0 && (
        <div className="border-t border-border pt-3 space-y-2">
          <h3 className="text-xs font-semibold text-muted-foreground">
            Waiting to be used ({invites.length})
          </h3>
          {invites.map(invite => (
            <div
              key={invite.id}
              className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 px-3 py-2"
            >
              <span className="text-sm font-medium truncate min-w-0 flex-1">{invite.email}</span>
              <span className="text-[11px] px-2 py-0.5 rounded-md bg-background text-muted-foreground shrink-0">
                {ROLE_LABELS[invite.role]}
              </span>
              <span className={`text-[11px] shrink-0 ${invite.expired ? 'text-destructive' : 'text-muted-foreground'}`}>
                {invite.expired
                  ? 'expired'
                  : `expires ${new Date(invite.expiresAt).toLocaleDateString()}`}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void copy(invite.url, invite.id)}
                  className="h-7 px-2 text-[11px]"
                  aria-label={`Copy invite link for ${invite.email}`}
                >
                  {copiedId === invite.id
                    ? <><Check className="h-3 w-3 mr-1 text-green-600" />Copied</>
                    : <><Copy className="h-3 w-3 mr-1" />Copy link</>}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleRevoke(invite)}
                  className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                  aria-label={`Withdraw invite for ${invite.email}`}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
