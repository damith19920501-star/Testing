/**
 * Security test specification for OTA Commission & Booking Control Hub Firestore rules.
 * Run against the Firebase Emulator Suite (`@firebase/rules-unit-testing`) when auditing locally.
 */

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Cross-user workspace read', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Cross-user property list', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Spoofed ownerId on property create', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified email write to workspace', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow field (isAdmin) on property create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow field (secret) on booking update', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'ID poisoning (>128 chars or special chars)', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Mutating immutable createdAt or ownerId', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Client-forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Orphaned booking without existing propertyId', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Negative grossLkr / out-of-range commissionPct / oversized notes', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unbounded rooms array (>50 entries)', expected: 'PERMISSION_DENIED' },
] as const;
