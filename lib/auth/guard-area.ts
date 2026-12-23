import 'server-only';

import { redirect } from 'next/navigation';
import { getUser } from '@/lib/db/queries';
import { canOpenArea, homePathFor, type Area } from '@/lib/auth/roles';

/**
 * Keep a role out of a section of the app it may not open.
 *
 * Hiding an item in the sidebar is not a boundary — the route still answers if
 * someone types it. This runs in the layout *and* in the workspace pages that
 * sit outside it, because `/projects/<id>` and `/panoramas/<id>` are their own
 * route trees with no shared layout to inherit a check from.
 *
 * For a supplier this is the whole boundary for the areas they cannot see at
 * all, which is why it is a role check and not a per-project one: they have no
 * access to images, panoramas or websites in any form, so there is nothing to
 * look up.
 */
export async function requireArea(area: Area) {
  const user = await getUser();
  if (!user) redirect('/sign-in');
  if (!canOpenArea(user.role, area)) redirect(homePathFor(user.role));
  return user;
}
