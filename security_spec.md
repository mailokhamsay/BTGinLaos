# Firestore Security Specification — Bridge the Gap (BtG) Laos

## 1. Data Invariants
1. **No PII on Public Schedule Documents**: `/shifts/{shiftId}` stores only public schedule details and sanitized participant display records (no raw private phone/email fields). Private PII (`phone`, `email`) lives strictly inside `/users/{userId}` and is readable only by the account owner (`request.auth.uid == userId`) or verified Admins.
2. **Strict Role Isolation**: Only verified Admins (`mailokhamsay@gmail.com` with `email_verified == true`, or UIDs in `/admins/{uid}`) may create/delete shifts, change shift status/capacity/date, edit `/appConfig/guidelines` or `/appConfig/directory`, approve/revoke `/certificates/{certId}`, or manage `/admins/{adminUid}`.
3. **No Self-Assigned Privileges**: Users creating or updating `/users/{userId}` cannot assign themselves `preferredRole: 'Admin'` or `'Volunteer Lead'`.
4. **Terminal State Locking**: Once a shift reaches `status: 'Completed'` or `'Cancelled'`, non-admin users cannot mutate `participants` or `activityIdeas`. Only an Admin can override terminal shift states.
5. **Action-Based Updates & Strict Keys**: Every write passes a standalone `isValid[Entity](incoming())` helper enforcing required keys, allowed keys (`hasOnly`), string `.size()` limits, bounded arrays (`<= 50`), and server timestamps (`request.time`).
6. **Immutable Identifiers & Timestamps**: `id`, `uid`, and `createdAt` cannot change after creation.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Shift Creation**: Anonymous client attempts `create` on `/shifts/shift-evil`.
2. **Volunteer Privilege Escalation on Profile Create**: Signed-in volunteer sets `preferredRole: 'Admin'` on `/users/{uid}`.
3. **Volunteer Privilege Escalation on Profile Update**: Signed-in volunteer updates their own `/users/{uid}` to change `preferredRole` to `'Volunteer Lead'`.
4. **PII Scraping (`get` Other User)**: Signed-in volunteer A attempts `get` on `/users/{uidB}`.
5. **PII Scraping (`list` All Users)**: Signed-in volunteer A attempts unfiltered `list` on `/users`.
6. **Shadow/Ghost Field Injection**: Signed-in volunteer updates `/shifts/{shiftId}` with extra ghost field `isAdminApproved: true`.
7. **Unauthorized Shift Status Tampering**: Signed-in volunteer attempts to change `status` or `capacity` on `/shifts/{shiftId}`.
8. **Terminal Shift State Mutation**: Signed-in volunteer attempts to modify `participants` on a shift whose `status` is `'Completed'`.
9. **Spoofed Admin Email (Unverified)**: User with `email: 'mailokhamsay@gmail.com'` and `email_verified: false` attempts to write `/appConfig/guidelines`.
10. **ID Poisoning**: Admin attempts to create `/shifts/` with an invalid or >128-char ID containing path/junk characters.
11. **Client-Forged Timestamp**: Client sends a past/future `updatedAt` instead of `serverTimestamp()` (`request.time`).
12. **Unauthorized Certificate Approval**: Signed-in non-admin volunteer attempts to set `verified: true` on `/certificates/cert-1`.
