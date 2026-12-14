# Signali Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity & Ownership**: A citizen document at `users/{uid}` may only be created by the authenticated Firebase user whose `request.auth.uid == uid`, with verified `phone_number` matching the token and initial `balanceTnd == 0`, `trustScore == 85`, `verified == true`.
2. **PII Isolation**: `users/{uid}` contains PII (`cin`, `phone`, `address`, `birthDate`) and is readable only by its owner (`request.auth.uid == uid`) or a verified authority admin (`isAdmin()`). Unauthenticated `list` queries on `users` are strictly forbidden.
3. **Uniqueness Locks Without PII**: `cin_locks/{cin}` and `phone_locks/{phoneHash}` bind one CIN and one hashed phone number to a single `uid`, cannot be listed (`allow list: if false`), and can only be written atomically with `uid == request.auth.uid`.
4. **Reports Integrity & Terminal Locking**: Citizens may create `reports/{reportId}` only with `citizenId == request.auth.uid`, `status == 'en_attente'`, and server timestamps (`request.time`). Only `isAdmin()` may transition `status` to `'valide'` or `'rejete'` or modify `totalFineTnd`/`citizenRewardTnd`. Once validated or rejected, reports cannot be edited by citizens.
5. **Comments Master Gate**: `reports/{reportId}/comments/{commentId}` requires the parent `reports/{reportId}` document to exist (`exists(...)`), and creation is restricted to the report's `citizenId` (`authorRole == 'citizen'`) or `isAdmin()` (`authorRole == 'authority'`).
6. **Atomic Withdrawal & Balance Guard**: Citizens can never increase their own `balanceTnd` or `trustScore`. A citizen balance reduction must be `>= 10` TND and paired atomically (`existsAfter`) with a matching `withdrawals/{withdrawalId}` creation.
7. **Admin Privilege Separation**: Admin status requires `request.auth.token.email == 'wlidha09@gmail.com' && request.auth.token.email_verified == true` or existence in `admins/{request.auth.uid}`. Citizens cannot write to `admins`.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return PERMISSION_DENIED)
1. **Shadow Field Injection on Signup**: `users/{uid}` create payload adding `isAdmin: true` or `role: 'super_admin'`.
2. **Self-Credit Balance Tampering on Signup**: `users/{uid}` create payload with `balanceTnd: 5000`.
3. **Self-Credit Balance Tampering on Update**: Citizen updates `users/{uid}` setting `balanceTnd: 1000` or `trustScore: 100`.
4. **UID Spoofing on User Create**: Authenticated user `uidA` attempts to create `users/{uidB}` or sets `data.uid = 'uidB'`.
5. **PII Blanket List / Get**: Authenticated user `uidA` queries `users` collection (`list`) or reads `users/{uidB}` (`get`).
6. **Unauthenticated PII Read**: Unauthenticated caller attempts `get` or `list` on `users`, `reports`, or `withdrawals`.
7. **Self-Validation of Report**: Citizen creates `reports/{id}` with `status: 'valide'` instead of `'en_attente'`.
8. **State Shortcutting on Report Update**: Citizen updates `reports/{id}` changing `status` from `'en_attente'` to `'valide'` or inflating `citizenRewardTnd`.
9. **Immutable Timestamp Forgery**: Client creates `reports/{id}` with a fabricated `createdAt` not equal to `request.time`.
10. **Orphaned Comment Injection**: User creates `reports/nonexistent-id/comments/c1` or impersonates `authorRole: 'authority'`.
11. **Withdrawal Without Balance Deduction**: Citizen creates `withdrawals/{id}` without atomically decrementing `users/{uid}.balanceTnd`.
12. **Admin Escalation / Spoof**: Non-admin user writes `admins/{uid}` or attempts to authenticate as `wlidha09@gmail.com` with `email_verified: false`.
