export const memberRoles = ['owner', 'editor', 'voter', 'viewer'] as const
export type MemberRole = (typeof memberRoles)[number]
export type TripAction = 'read' | 'update' | 'invite' | 'remove' | 'change_role' | 'vote' | 'delete'

const permissions: Record<MemberRole, ReadonlySet<TripAction>> = {
  owner: new Set(['read', 'update', 'invite', 'remove', 'change_role', 'vote', 'delete']),
  editor: new Set(['read', 'update', 'invite', 'remove', 'vote']),
  voter: new Set(['read', 'vote']),
  viewer: new Set(['read']),
}

export function can(role: MemberRole, action: TripAction) {
  return permissions[role].has(action)
}
