/**
 * Who is who in the tool, and which parts of it each role may open.
 *
 * `public.users.role` has carried a CHECK constraint for
 * admin | pm | supplier | client | member since migration 005, but only
 * `admin` and `member` were ever implemented. `supplier` was always meant for
 * the people outside the company who produce the material we review — the 360°
 * photographers, the 3D artists — so that is the slot an external partner goes
 * in, rather than a sixth name meaning the same thing.
 *
 * The rule that matters: a supplier is not staff. They deliver into tours they
 * have been given and see nothing else, so every check here is deny-by-default.
 */

export const ROLES = ['admin', 'pm', 'supplier', 'client', 'member'] as const;
export type Role = (typeof ROLES)[number];

/** Roles an admin can hand out from the team page. */
export const ASSIGNABLE_ROLES: Role[] = ['admin', 'pm', 'supplier', 'member'];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  pm: 'Project manager',
  supplier: 'Supplier (external)',
  client: 'Client',
  member: 'Member',
};

export const ROLE_HINTS: Record<Role, string> = {
  admin: 'Full access, including the team page and project access.',
  pm: 'Works across reviews like a member.',
  supplier: 'Outside the company. Tours only, and only the tours they are given.',
  client: 'Reserved. Clients use share links, not logins.',
  member: 'Staff. Sees the reviews an admin has given them.',
};

export function asRole(value: string | null | undefined): Role {
  return (ROLES as readonly string[]).includes(value ?? '') ? (value as Role) : 'member';
}

export function isAdmin(role: string | null | undefined): boolean {
  return role === 'admin';
}

/** Outside the company — the check that gates everything below. */
export function isSupplier(role: string | null | undefined): boolean {
  return role === 'supplier';
}

/** The sections of the app, named by the first segment of their route. */
export type Area = 'projects' | 'panoramas' | 'websites' | 'tours' | 'team' | 'archive' | 'settings';

/** Only tours and their own account page; never another review type. */
const SUPPLIER_AREAS: readonly Area[] = ['tours', 'settings'];

const ADMIN_ONLY_AREAS: readonly Area[] = ['team', 'archive'];

export function canOpenArea(role: string | null | undefined, area: Area): boolean {
  if (isAdmin(role)) return true;
  if (ADMIN_ONLY_AREAS.includes(area)) return false;
  if (isSupplier(role)) return SUPPLIER_AREAS.includes(area);
  return true;
}

/** Where a role lands when it signs in, or asks for somewhere it may not go. */
export function homePathFor(role: string | null | undefined): string {
  return isSupplier(role) ? '/tours' : '/projects';
}

/**
 * Whether a role may start a new tour.
 *
 * Admins always could. Suppliers may now, because delivering a tour is the
 * whole reason they have a login, and the tour they create is granted to them
 * alone so it cannot widen what they can see. Everyone else is left exactly as
 * before — members and PMs have never had a "New tour" button and this is not
 * the change that should give them one.
 */
export function canCreateTours(role: string | null | undefined): boolean {
  return isAdmin(role) || isSupplier(role);
}
