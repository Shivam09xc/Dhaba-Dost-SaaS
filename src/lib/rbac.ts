export type PlatformRole = 'super_admin' | 'support' | 'viewer';
export type DhabaRole = 'owner' | 'cashier' | 'waiter' | 'kitchen';
export type LeadStatus =
  | 'signed_up'
  | 'viewed_plans'
  | 'payment_pending'
  | 'paid'
  | 'expired';

export type PlatformAction =
  | 'leads.view'
  | 'leads.update'
  | 'payments.view'
  | 'payments.verify'
  | 'subscriptions.view'
  | 'subscriptions.manage'
  | 'plans.manage'
  | 'admins.manage'
  | 'roles.assign'
  | 'audit.view';

export type DhabaAction =
  | 'bills.create'
  | 'bills.cancel'
  | 'bills.discount'
  | 'orders.create'
  | 'kot.update'
  | 'menu.manage'
  | 'reports.view'
  | 'khata.manage'
  | 'expenses.manage'
  | 'stock.manage'
  | 'staff.manage'
  | 'settings.manage'
  | 'audit.view';

export const PLATFORM_PERMISSIONS: Readonly<
  Record<PlatformRole, readonly PlatformAction[]>
> = {
  super_admin: [
    'leads.view',
    'leads.update',
    'payments.view',
    'payments.verify',
    'subscriptions.view',
    'subscriptions.manage',
    'plans.manage',
    'admins.manage',
    'roles.assign',
    'audit.view',
  ],
  support: [
    'leads.view',
    'leads.update',
    'payments.view',
    'subscriptions.view',
    'audit.view',
  ],
  viewer: ['leads.view', 'payments.view', 'subscriptions.view', 'audit.view'],
};

export const DHABA_PERMISSIONS: Readonly<
  Record<DhabaRole, readonly DhabaAction[]>
> = {
  owner: [
    'bills.create',
    'bills.cancel',
    'bills.discount',
    'orders.create',
    'kot.update',
    'menu.manage',
    'reports.view',
    'khata.manage',
    'expenses.manage',
    'stock.manage',
    'staff.manage',
    'settings.manage',
    'audit.view',
  ],
  cashier: [
    'bills.create',
    'bills.discount',
    'orders.create',
    'kot.update',
    'khata.manage',
    'reports.view',
  ],
  waiter: ['orders.create', 'kot.update'],
  kitchen: ['kot.update'],
};

export function hasPlatformPermission(
  role: PlatformRole | null | undefined,
  action: PlatformAction,
  active = true
): boolean {
  if (!active || !role) return false;
  return PLATFORM_PERMISSIONS[role]?.includes(action) ?? false;
}

export function hasDhabaPermission(
  role: DhabaRole | null | undefined,
  action: DhabaAction,
  active = true
): boolean {
  if (!active || !role) return false;
  return DHABA_PERMISSIONS[role]?.includes(action) ?? false;
}

export type RoleAssignmentReason =
  | 'SELF_ROLE_CHANGE_FORBIDDEN'
  | 'ACTOR_INACTIVE'
  | 'PLATFORM_SUPER_ADMIN_REQUIRED'
  | 'DHABA_OWNER_REQUIRED'
  | 'DHABA_CANNOT_ASSIGN_PLATFORM_ROLE'
  | 'CROSS_TENANT_FORBIDDEN'
  | 'INVALID_ROLE_FOR_SCOPE';

export interface CanAssignRoleInput {
  actorScope: 'platform' | 'dhaba';
  actorRole: PlatformRole | DhabaRole | null | undefined;
  actorRestaurantId: string | null | undefined;
  actorUserId: string;
  actorActive?: boolean;
  targetScope: 'platform' | 'dhaba';
  targetRole: PlatformRole | DhabaRole;
  targetRestaurantId: string | null | undefined;
  targetUserId: string;
}

export interface RoleDecision {
  allowed: boolean;
  reason?: RoleAssignmentReason;
}

const PLATFORM_ROLES: readonly string[] = ['super_admin', 'support', 'viewer'];
const DHABA_ROLES: readonly string[] = ['owner', 'cashier', 'waiter', 'kitchen'];

export function canAssignRole(input: CanAssignRoleInput): RoleDecision {
  const {
    actorScope,
    actorRole,
    actorRestaurantId,
    actorUserId,
    actorActive = true,
    targetScope,
    targetRole,
    targetRestaurantId,
    targetUserId,
  } = input;

  if (!actorActive || !actorRole) {
    return { allowed: false, reason: 'ACTOR_INACTIVE' };
  }

  if (actorUserId === targetUserId) {
    return { allowed: false, reason: 'SELF_ROLE_CHANGE_FORBIDDEN' };
  }

  if (targetScope === 'platform') {
    if (!PLATFORM_ROLES.includes(targetRole)) {
      return { allowed: false, reason: 'INVALID_ROLE_FOR_SCOPE' };
    }
    if (actorScope !== 'platform') {
      return { allowed: false, reason: 'DHABA_CANNOT_ASSIGN_PLATFORM_ROLE' };
    }
    if (actorRole !== 'super_admin') {
      return { allowed: false, reason: 'PLATFORM_SUPER_ADMIN_REQUIRED' };
    }
    return { allowed: true };
  }

  // targetScope === 'dhaba'
  if (!DHABA_ROLES.includes(targetRole)) {
    return { allowed: false, reason: 'INVALID_ROLE_FOR_SCOPE' };
  }
  if (actorScope === 'platform') {
    if (actorRole !== 'super_admin') {
      return { allowed: false, reason: 'PLATFORM_SUPER_ADMIN_REQUIRED' };
    }
    if (!targetRestaurantId) {
      return { allowed: false, reason: 'CROSS_TENANT_FORBIDDEN' };
    }
    return { allowed: true };
  }

  if (actorRole !== 'owner') {
    return { allowed: false, reason: 'DHABA_OWNER_REQUIRED' };
  }
  if (!actorRestaurantId || !targetRestaurantId || actorRestaurantId !== targetRestaurantId) {
    return { allowed: false, reason: 'CROSS_TENANT_FORBIDDEN' };
  }
  return { allowed: true };
}

export interface PlatformAdminRecord {
  id: string;
  role: PlatformRole;
  active: boolean;
}

export interface LastGuardDecision {
  allowed: boolean;
  reason?: 'TARGET_NOT_FOUND' | 'LAST_SUPER_ADMIN' | 'LAST_OWNER';
}

export function canRemoveOrDemotePlatformAdmin(
  admins: readonly PlatformAdminRecord[],
  targetId: string
): LastGuardDecision {
  const target = admins.find((a) => a.id === targetId);
  if (!target) {
    return { allowed: false, reason: 'TARGET_NOT_FOUND' };
  }
  if (target.role !== 'super_admin' || !target.active) {
    return { allowed: true };
  }
  const otherActiveSuperAdmins = admins.filter(
    (a) => a.id !== targetId && a.role === 'super_admin' && a.active
  );
  if (otherActiveSuperAdmins.length === 0) {
    return { allowed: false, reason: 'LAST_SUPER_ADMIN' };
  }
  return { allowed: true };
}

export interface DhabaUserRecord {
  id: string;
  restaurantId: string;
  role: DhabaRole;
  active: boolean;
}

export function canRemoveOrDemoteDhabaUser(
  users: readonly DhabaUserRecord[],
  targetId: string
): LastGuardDecision {
  const target = users.find((u) => u.id === targetId);
  if (!target) {
    return { allowed: false, reason: 'TARGET_NOT_FOUND' };
  }
  if (target.role !== 'owner' || !target.active) {
    return { allowed: true };
  }
  const otherActiveOwners = users.filter(
    (u) =>
      u.id !== targetId &&
      u.restaurantId === target.restaurantId &&
      u.role === 'owner' &&
      u.active
  );
  if (otherActiveOwners.length === 0) {
    return { allowed: false, reason: 'LAST_OWNER' };
  }
  return { allowed: true };
}

export function assertTenantAccess(
  actorRestaurantId: string | null | undefined,
  targetRestaurantId: string | null | undefined
): void {
  if (!actorRestaurantId || !targetRestaurantId || actorRestaurantId !== targetRestaurantId) {
    throw new Error('CROSS_TENANT_ACCESS_DENIED');
  }
}

const LEAD_TRANSITIONS: Readonly<Record<LeadStatus, readonly LeadStatus[]>> = {
  signed_up: ['viewed_plans', 'payment_pending', 'paid', 'expired'],
  viewed_plans: ['payment_pending', 'paid', 'expired'],
  payment_pending: ['paid', 'expired'],
  paid: ['expired'],
  expired: ['viewed_plans', 'payment_pending', 'paid'],
};

export function canTransitionLeadStatus(from: LeadStatus, to: LeadStatus): boolean {
  if (from === to) return true;
  return LEAD_TRANSITIONS[from]?.includes(to) ?? false;
}
