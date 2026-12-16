/**
 * Security test specification verifying that all "Dirty Dozen" payloads
 * against Bridge the Gap (BtG) Laos Firestore rules are rejected with PERMISSION_DENIED.
 *
 * Run with Firebase Emulator Suite + @firebase/rules-unit-testing when executing locally.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: 'unauthenticated' | 'volunteer' | 'unverified_admin_email' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated shift creation',
    actor: 'unauthenticated',
    operation: 'create',
    path: 'shifts/shift-evil-1',
    payload: { id: 'shift-evil-1', date: '2027-01-10', status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-assigned Admin role on user profile creation',
    actor: 'volunteer',
    operation: 'create',
    path: 'users/volunteer-uid-1',
    payload: {
      uid: 'volunteer-uid-1',
      fullName: 'Attacker',
      phone: '020 9999 0000',
      languages: 'EN',
      preferredRole: 'Admin',
      participationMode: 'onsite',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-assigned Volunteer Lead role on profile update',
    actor: 'volunteer',
    operation: 'update',
    path: 'users/volunteer-uid-1',
    payload: { preferredRole: 'Volunteer Lead' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-user PII get request',
    actor: 'volunteer',
    operation: 'get',
    path: 'users/other-volunteer-uid',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unscoped users collection list scraping',
    actor: 'volunteer',
    operation: 'list',
    path: 'users',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow ghost field injection on shift update',
    actor: 'volunteer',
    operation: 'update',
    path: 'shifts/shift-1',
    payload: { participants: [], isAdminApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Volunteer modifying shift status or capacity',
    actor: 'volunteer',
    operation: 'update',
    path: 'shifts/shift-1',
    payload: { status: 'Confirmed', capacity: 99 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Volunteer mutating a Completed terminal shift',
    actor: 'volunteer',
    operation: 'update',
    path: 'shifts/shift-completed',
    payload: { participants: [] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Spoofed admin email with email_verified=false writing guidelines',
    actor: 'unverified_admin_email',
    operation: 'update',
    path: 'appConfig/guidelines',
    payload: { type: 'guidelines', sections: [], updatedBy: 'spoof' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'ID poisoning with oversized invalid document ID',
    actor: 'admin',
    operation: 'create',
    path: `shifts/${'a'.repeat(160)}!bad`,
    payload: { id: `${'a'.repeat(160)}!bad` },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-forged timestamp instead of server request.time',
    actor: 'admin',
    operation: 'create',
    path: 'shifts/shift-forged-ts',
    payload: {
      id: 'shift-forged-ts',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Volunteer approving own certificate',
    actor: 'volunteer',
    operation: 'update',
    path: 'certificates/cert-1',
    payload: { verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
