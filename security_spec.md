# Security Specification — OTA Commission & Booking Control Hub

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`properties`, `bookings`, `icals`) is strictly private to `request.auth.uid == userId`.
2. Writes require a verified Google account (`request.auth.token.email_verified == true`) and server timestamps (`createdAt == request.time`, `updatedAt == request.time`).
3. `ownerId`, `id`, and `createdAt` are strictly immutable after document creation.
4. Every document ID (`userId`, `propertyId`, `bookingId`, `icalId`) and reference ID (`propertyId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
5. Every booking and iCal mapping must reference an existing property document inside the same owner's workspace (`existsAfter`).
6. All strings have explicit `.size()` maximum bounds; `rooms` array is bounded to `<= 50` items with element-type verification on index 0 when non-empty.
7. No shadow fields are accepted on `create` (`hasAll` + `hasOnly`) or `update` (`affectedKeys().hasOnly(...)`).
8. All `allow list` rules explicitly verify `isOwner(userId) && resource.data.ownerId == request.auth.uid`.

## 2. Dirty Dozen Attack Payloads (Expected: `PERMISSION_DENIED`)
1. **Cross-user read** — User B reads `/users/userA`.
2. **Cross-user property list** — User B lists `/users/userA/properties`.
3. **Spoofed ownerId on create** — User A creates `/users/userA/properties/p1` with `ownerId: "userB"`.
4. **Unverified email write** — User A with `email_verified: false` updates `/users/userA`.
5. **Shadow field injection on create** — User A creates property with extra field `isAdmin: true`.
6. **Shadow field injection on update** — User A updates booking with extra field `secret: "x"`.
7. **ID poisoning** — User A creates property at `/users/userA/properties/bad$id/..` or `>128` chars.
8. **Immutable field mutation** — User A updates booking changing `createdAt` or `ownerId`.
9. **Client-forged timestamp** — User A creates booking with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Orphaned booking** — User A creates booking referencing non-existent `propertyId: "ghost_prop"`.
11. **Value poisoning** — User A updates booking with `grossLkr: -500` or `commissionPct: 250` or `notes` of length 5000.
12. **Unbounded rooms array** — User A creates property with 51 entries in `rooms`.
