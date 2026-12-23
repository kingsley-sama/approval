'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, UserPlus, Users, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/confirm-dialog';
import {
  grantTourAccess,
  listTourAccess,
  revokeTourAccess,
  type TourAccessEntry,
} from '@/app/actions/tour-projects';
import { asRole, ROLE_LABELS } from '@/lib/auth/roles';

interface TourAccessManagerProps {
  projectId: string;
  tourName: string;
}

/**
 * Who, besides admins, may open this tour.
 *
 * This exists because `tour_project_access` became a real permission: a
 * supplier now sees only the tours they created or were given, so without a
 * way to give them one, handing a tour over would be impossible. Admins are
 * not listed — they reach every tour by role, and showing them would imply a
 * grant that could be removed.
 */
export default function TourAccessManager({ projectId, tourName }: TourAccessManagerProps) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<TourAccessEntry[]>([]);
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setEntries(await listTourAccess(projectId));
    setIsLoading(false);
  }, [projectId]);

  useEffect(() => { if (open) void load(); }, [open, load]);

  const handleGrant = async () => {
    const addr = email.trim();
    if (!addr) return;
    setIsSaving(true);
    setError(null);
    const result = await grantTourAccess(projectId, addr.toLowerCase());
    setIsSaving(false);
    if (!result.success) {
      setError(result.error ?? 'Could not give access.');
      return;
    }
    setEmail('');
    await load();
  };

  const handleRevoke = async (entry: TourAccessEntry) => {
    const ok = await confirm({
      title: 'Take away access?',
      description: `${entry.email} will no longer see “${tourName}”. Anything they already uploaded stays.`,
      confirmText: 'Take away',
      cancelText: 'Keep',
      destructive: true,
    });
    if (!ok) return;
    const result = await revokeTourAccess(projectId, entry.email);
    if (!result.success) {
      setError(result.error ?? 'Could not take away access.');
      return;
    }
    await load();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 h-8 px-3 text-xs"
          aria-label="Who can open this tour"
        >
          <Users className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Access</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Who can open this tour</DialogTitle>
          <DialogDescription>
            Admins always can. Add the address of anyone else who needs to work on it — a
            supplier uploading the panoramas, for instance. They must already have an account.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input
            type="email"
            placeholder="person@example.com"
            value={email}
            onChange={e => { setEmail(e.target.value); setError(null); }}
            onKeyDown={e => { if (e.key === 'Enter') void handleGrant(); }}
            className="h-9 text-sm"
          />
          <Button
            size="sm"
            onClick={() => void handleGrant()}
            disabled={isSaving || !email.trim()}
            className="h-9 text-xs shrink-0"
          >
            {isSaving
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : <UserPlus className="h-3.5 w-3.5" />}
          </Button>
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        <div className="space-y-1.5 max-h-64 overflow-y-auto">
          {isLoading ? (
            <p className="text-xs text-muted-foreground py-2">Loading…</p>
          ) : entries.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              Nobody outside the admins has been given this tour yet.
            </p>
          ) : (
            entries.map(entry => (
              <div
                key={entry.email}
                className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{entry.name ?? entry.email}</p>
                  {entry.name && (
                    <p className="text-[11px] text-muted-foreground truncate">{entry.email}</p>
                  )}
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded-md bg-background text-muted-foreground shrink-0">
                  {entry.hasAccount ? ROLE_LABELS[asRole(entry.role)] : 'No account yet'}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleRevoke(entry)}
                  className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive shrink-0"
                  aria-label={`Take away access for ${entry.email}`}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
