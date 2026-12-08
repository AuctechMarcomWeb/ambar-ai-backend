# Amber AI Backend ❌€“ API Documentation

**Base URL:** `http://localhost:5000/api/v1`  
**Authentication:** Bearer token in `Authorization` header  
**Content-Type:** `application/json`

---

## Standard Response Envelopes

### Success
```json
{ "success": true, "message": "...", "data": {} }
```

### Error
```json
{ "success": false, "message": "...", "errors": [] }
```

### Validation Error
```json
{
  "success": false,
  "message": "Validation failed.",
  "errors": [{ "field": "email", "message": "Invalid email address." }]
}
```

---

## HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200  | Success |
| 201  | Created |
| 400  | Bad request |
| 401  | Unauthorized |
| 403  | Forbidden |
| 404  | Not found |
| 409  | Conflict |
| 422  | Validation error |
| 429  | Too many requests |
| 500  | Internal server error |
| 503  | Service unavailable |

---

## Health Check

### GET /health

**Description:** Check server and database status.  
**Auth:** None  
**Roles:** Public

**Success Response (200):**
```json
{
  "success": true,
  "message": "Server is running.",
  "database": "CONNECTED",
  "timestamp": "2026-12-01T07:30:00.000Z"
}
```

**Error Response (503):**
```json
{
  "success": false,
  "message": "Database connection unavailable.",
  "database": "DISCONNECTED",
  "timestamp": "2026-12-01T07:30:00.000Z"
}
```

---

## Authentication APIs

### POST /auth/login

**Description:** Log in with userId and password.  
**Auth:** None  
**Rate limit:** 10 per 15 min per IP

**Request Body:**
```json
{
  "userId": "AMB54565",
  "password": "Rahul@123",
  "fcmToken": "optional-firebase-token"
}
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "Login successful.",
  "data": {
    "token": "eyJhbGc...",
    "user": {
      "id": "uuid",
      "userId": "AMB54565",
      "name": "Rahul Gautam",
      "email": "rahul@example.com",
      "phone": "9876543210",
      "gender": "MALE",
      "roles": ["HOD", "TRANSPORT_MANAGER"],
      "status": "ACTIVE",
      "mustChangePassword": true,
      "lastLoginAt": "2026-12-01T07:30:00.000Z"
    }
  }
}
```

**Error Responses:**
- 401: Invalid credentials
- 403: Account is inactive
- 422: Validation error
- 429: Too many attempts

---

### POST /auth/login/otp/send

**Description:** Send a login OTP to the user's registered email.  
**Auth:** None  
**Rate limit:** 5 per 10 min per IP

**Request Body:**
```json
{ "identifier": "AMB54565" }
```
Accepts userId, email or phone as identifier.

**Success Response (200):**
```json
{
  "success": true,
  "message": "If the account exists, an OTP has been sent.",
  "data": { "challengeId": "uuid" }
}
```

---

### POST /auth/login/otp/resend

**Description:** Resend login OTP (60s cooldown enforced).  
**Auth:** None

**Request Body:**
```json
{ "challengeId": "uuid" }
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "OTP resent successfully.",
  "data": { "challengeId": "uuid" }
}
```

**Error Responses:**
- 400: Invalid challenge ID or already used
- 429: Cooldown active or rate limit

---

### POST /auth/login/otp/verify

**Description:** Verify OTP and get access token.  
**Auth:** None

**Request Body:**
```json
{
  "challengeId": "uuid",
  "otp": "123456",
  "fcmToken": "optional-firebase-token"
}
```

**Success Response (200):** Same as password login.

**Error Responses:**
- 400: Invalid OTP, expired, or max attempts exceeded

---

### PATCH /auth/change-password

**Description:** Change the authenticated user's password.  
**Auth:** Required  
**Roles:** Any authenticated user

**Headers:** `Authorization: Bearer <token>`

**Request Body:**
```json
{
  "oldPassword": "Rahul@123",
  "newPassword": "NewPass@2026"
}
```

**Password requirements:** Min 8 chars, uppercase, lowercase, number, special character.

**Success Response (200):**
```json
{ "success": true, "message": "Password changed successfully.", "data": null }
```

**Error Responses:**
- 400: Old password incorrect, same password, or weak password
- 401: Unauthorized

---

### POST /auth/forgot-password/send-otp

**Description:** Send password reset OTP to registered email.  
**Auth:** None

**Request Body:**
```json
{ "email": "rahul@example.com" }
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "If the email is registered, an OTP has been sent.",
  "data": { "challengeId": "uuid" }
}
```

---

### POST /auth/forgot-password/resend-otp

**Description:** Resend reset password OTP.  
**Auth:** None

**Request Body:** `{ "challengeId": "uuid" }`

---

### POST /auth/forgot-password/verify-otp

**Description:** Verify reset OTP and get a one-time reset token.  
**Auth:** None

**Request Body:**
```json
{ "challengeId": "uuid", "otp": "123456" }
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "OTP verified successfully.",
  "data": {
    "resetToken": "eyJhbGc...",
    "expiresIn": 600
  }
}
```

---

### POST /auth/reset-password

**Description:** Reset password using the one-time reset token.  
**Auth:** None (uses resetToken)

**Request Body:**
```json
{
  "resetToken": "eyJhbGc...",
  "newPassword": "NewPass@2026",
  "confirmPassword": "NewPass@2026"
}
```

**Success Response (200):**
```json
{ "success": true, "message": "Password reset successfully.", "data": null }
```

**Error Responses:**
- 400: Invalid/expired token, passwords don't match, weak password

---

### GET /auth/profile

**Description:** Get the authenticated user's profile.  
**Auth:** Required  
**Roles:** Any authenticated user

**Headers:** `Authorization: Bearer <token>`

**Success Response (200):**
```json
{
  "success": true,
  "message": "Profile fetched successfully.",
  "data": {
    "id": "uuid",
    "userId": "AMB54565",
    "name": "Rahul Gautam",
    "email": "rahul@example.com",
    "phone": "9876543210",
    "gender": "MALE",
    "roles": ["HOD"],
    "status": "ACTIVE",
    "mustChangePassword": false,
    "lastLoginAt": "2026-12-01T07:30:00.000Z",
    "createdAt": "2026-11-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T07:30:00.000Z"
  }
}
```

---

### PATCH /auth/fcm-token

**Description:** Update or remove the user's FCM device token.  
**Auth:** Required

**Request Body:**
```json
{ "fcmToken": "firebase-device-token-here" }
```
Send `null` to remove the token.

**Success Response (200):**
```json
{ "success": true, "message": "FCM token updated successfully.", "data": null }
```

---

### POST /auth/logout

**Description:** Log out and invalidate the current session.  
**Auth:** Required

**Success Response (200):**
```json
{ "success": true, "message": "Logged out successfully.", "data": null }
```

---

## User Management APIs

### POST /users

**Description:** Create a new user. Password and userId are auto-generated.  
**Auth:** Required  
**Roles:** Super Admin, Admin  
**Admin restriction:** Cannot assign Super Admin role

**Request Body:**
```json
{
  "name": "Rahul Gautam",
  "phone": "9876543210",
  "email": "rahul@example.com",
  "gender": "MALE",
  "roles": ["HOD", "TRANSPORT_MANAGER"],
  "status": "ACTIVE"
}
```

**Success Response (201):**
```json
{
  "success": true,
  "message": "User created successfully.",
  "data": {
    "id": "uuid",
    "userId": "AMB54565",
    "name": "Rahul Gautam",
    "email": "rahul@example.com",
    "phone": "9876543210",
    "gender": "MALE",
    "roles": ["HOD", "TRANSPORT_MANAGER"],
    "status": "ACTIVE",
    "mustChangePassword": true,
    "createdAt": "2026-12-01T07:30:00.000Z"
  }
}
```

**Error Responses:**
- 409: Duplicate email or phone
- 403: Insufficient role
- 422: Validation error

---

### GET /users

**Description:** List users with filtering, search and pagination.  
**Auth:** Required  
**Roles:** Super Admin, Admin

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| page | integer | 1 | Page number |
| limit | integer | 10 | Records per page (max 100) |
| isPagination | boolean | true | Disable for full list |
| search | string | ❌€” | Search name, email, phone, userId |
| role | string | ❌€” | Filter by role(s), comma-separated |
| status | ACTIVE\|INACTIVE | ❌€” | Filter by status |
| gender | MALE\|FEMALE\|OTHER | ❌€” | Filter by gender |
| startDate | ISO date | ❌€” | createdAt from |
| endDate | ISO date | ❌€” | createdAt to |
| lastLoginStartDate | ISO date | ❌€” | lastLoginAt from |
| lastLoginEndDate | ISO date | ❌€” | lastLoginAt to |
| sortBy | string | createdAt | Sorting field |
| sortOrder | asc\|desc | desc | Sort direction |

**Examples:**
```
GET /api/v1/users?page=1&limit=10&search=rahul&status=ACTIVE&role=HOD
GET /api/v1/users?role=ADMIN,HOD
GET /api/v1/users?isPagination=false
```

**Paginated Success Response (200):**
```json
{
  "success": true,
  "message": "Users fetched successfully.",
  "data": [...],
  "pagination": {
    "isPagination": true,
    "totalRecords": 100,
    "totalPages": 10,
    "currentPage": 1,
    "limit": 10,
    "hasNextPage": true,
    "hasPreviousPage": false
  }
}
```

**Non-paginated Response:**
```json
{
  "success": true,
  "message": "Users fetched successfully.",
  "data": [...],
  "pagination": { "isPagination": false, "totalRecords": 100 }
}
```

---

### GET /users/:id

**Description:** Get a user by internal UUID.  
**Auth:** Required  
**Roles:** Super Admin, Admin

**Path Parameter:** `id` ❌€“ UUID

**Success Response (200):** User object (no password)

**Error Response:** 404 if not found

---

### GET /users/by-user-id/:userId

**Description:** Get a user by their public userId (e.g. AMB54565).  
**Auth:** Required  
**Roles:** Super Admin, Admin

**Example:** `GET /api/v1/users/by-user-id/AMB54565`

---

### PATCH /users/:id

**Description:** Update user fields (not password, userId or audit fields).  
**Auth:** Required  
**Roles:** Super Admin, Admin

**Request Body (all fields optional):**
```json
{
  "name": "Rahul Kumar",
  "phone": "9876543211",
  "email": "rahul2@example.com",
  "gender": "MALE",
  "roles": ["ADMIN"],
  "status": "ACTIVE"
}
```

**Error Responses:**
- 409: Duplicate email or phone
- 403: Insufficient permissions (e.g. Admin trying to update Super Admin)

---

### PATCH /users/:id/status

**Description:** Activate or deactivate a user. Active status change takes immediate effect.  
**Auth:** Required  
**Roles:** Super Admin, Admin

**Request Body:**
```json
{ "status": "INACTIVE" }
```

**Error Responses:**
- 409: Cannot deactivate the last active Super Admin

---

### DELETE /users/:id

**Description:** Permanently delete a user.  
**Auth:** Required  
**Roles:** Super Admin, Admin

**Error Responses:**
- 409: Cannot delete yourself, or cannot delete last active Super Admin

---

## Roles Reference

| Role | Label |
|------|-------|
| SUPERADMIN | Super Admin |
| ADMIN | Admin |
| HOD | HOD |
| TRANSPORT_MANAGER | Transport Manager |
| DISPATCH | Dispatch |
| GATE | Gate |
| LOADING | Loading |
| EMPLOYEE | Employee |
| DRIVER_TRANSPORTER | Driver/Transporter |

---

## Role Permission Matrix

| Endpoint | Super Admin | Admin | Others |
|----------|----------|-------|--------|
| Create User | ✅ | ✅ | ❌Œ |
| Get All Users | ✅ | ✅ | ❌Œ |
| Get User By ID | ✅ | ✅ | ❌Œ |
| Get User By UserId | ✅ | ✅ | ❌Œ |
| Update User | ✅ | ✅ | ❌Œ |
| Update Status | ✅ | ✅ | ❌Œ |
| Delete User | ✅ | ✅ | ❌Œ |
| Profile | ✅ | ✅ | ✅ |
| Change Password | ✅ | ✅ | ✅ |
| Update FCM Token | ✅ | ✅ | ✅ |
| Logout | ✅ | ✅ | ✅ |
| Login (all) | Public | Public | Public |
| Forgot Password (all) | Public | Public | Public |

**Additional restrictions:**
- Admin cannot assign the Super Admin role
- Admin cannot modify Super Admin accounts
- Only Super Admin can assign the Super Admin role
- Last active Super Admin cannot be deactivated or deleted

---

## Security Notes

1. **Plaintext passwords** ❌€“ Initial password storage is plaintext as explicitly requested for development. Migrate to bcrypt/Argon2 before production.
2. **OTP hashing** ❌€“ OTPs are stored as HMAC-SHA256 keyed hashes. Never stored or logged in plain form.
3. **Token invalidation** ❌€“ Logging out or changing password sets `passwordChangedAt` to now, invalidating all previously issued JWTs.
4. **Reset tokens** ❌€“ Single-use, hashed and stored in the user record. Expire after `RESET_TOKEN_EXPIRY_MINUTES`.
5. **User enumeration** ❌€“ Send OTP and forgot password endpoints return identical responses for found/not-found accounts.

---

## VPS Migration Guide

To migrate from Neon to a self-hosted PostgreSQL VPS:

1. Set up PostgreSQL on your VPS (e.g. Ubuntu + PostgreSQL 16).
2. Update `DATABASE_URL` to: `postgresql://user:password@vps-ip:5432/dbname`
3. Remove the `DATABASE_URL_DIRECT` if not needed (or set it to the same value).
4. Run `npm run db:deploy` to apply migrations.
5. Run `npm run seed` for the initial Super Admin account.
6. No application code changes are required.


---

## Asset Category APIs

**Base:** `/api/v1/asset-categories`
**Auth:** Required — Roles: SUPERADMIN, ADMIN (all endpoints)

### POST /
Create category. `categoryId` auto-generates ("0001", "0002"...).

```json
{
  "categoryName": "IT Equipment",
  "assetType": "IT",
  "maintenance": 6,
  "depreciation": 25,
  "description": "Laptops, desktops",
  "status": "ACTIVE"
}
```
- `maintenance`: months cycle (int, optional)
- `depreciation`: annual % (float, optional)
- 409: duplicate categoryName

### GET /
Query params: `page`, `limit` (max 100), `isPagination`, `search` (name/categoryId/assetType/description), `assetType`, `status`, `includeDeleted` (default false), `startDate`, `endDate`, `sortBy`, `sortOrder`.

### GET /:id | GET /by-category-id/:categoryId
404 if not found or soft-deleted.

### PATCH /:id
Update name/assetType/maintenance/depreciation/description. categoryId never changes. 409 on duplicate name.

### PATCH /:id/status
`{"status": "INACTIVE"}`

### PATCH /:id/restore
Undo soft delete.

### DELETE /:id
Soft delete (isDeleted=true, hidden from default listing).

### DELETE /:id/permanent
Permanent delete — record hamesha ke liye.

---

## Company / Facility APIs

**Base:** `/api/v1/companies`
**Auth:** Required — Roles: SUPERADMIN, ADMIN (all endpoints)

### POST /
Create company. `companyId` auto-generates ("C001", "C002"...).

```json
{
  "companyName": "Ambee Industries",
  "companyCode": "AMBI",
  "contactNumber": "9876500001",
  "state": "Madhya Pradesh",
  "city": "Indore",
  "status": "ACTIVE"
}
```
- `companyCode`: uppercase ho jata hai, unique, sirf letters/numbers/hyphen
- 409: duplicate name ya code

### GET /
Query params: `page`, `limit`, `isPagination`, `search` (name/code/ID/contact/state/city), `state`, `city`, `status`, `includeDeleted`, `startDate`, `endDate`, `sortBy`, `sortOrder`.

### GET /:id | GET /by-company-id/C001
404 if not found or soft-deleted.

### PATCH /:id
Update name/code/contact/state/city. categoryId never changes. 409 on duplicate.

### PATCH /:id/status
`{"status": "INACTIVE"}`

### PATCH /:id/restore
Undo soft delete.

### DELETE /:id
Soft delete (isDeleted=true).

### DELETE /:id/permanent
Permanent delete.

---

## Location APIs

**Base:** `/api/v1/locations`
**Auth:** Required — Roles: SUPERADMIN, ADMIN (all endpoints)

### POST /
`locationId` auto-generates ("L001", "L002"...). `companyId` = Company ka **UUID** (C001 nahi, UUID chahiye).

```json
{
  "locationName": "Indore Main Plant",
  "locationCode": "IND-01",
  "companyId": "company-uuid-yahan",
  "locationType": "PLANT",
  "city": "Indore",
  "status": "ACTIVE"
}
```
- 404: companyId invalid ya company deleted
- 409: duplicate locationName ya locationCode

### GET /
Query params: `page`, `limit`, `isPagination`, `search` (name/code/ID/type/city/company-name), `companyId` (UUID), `locationType`, `city`, `status`, `includeDeleted`, `startDate`, `endDate`, `sortBy`, `sortOrder`.
Response me har location ke saath company ka naam bhi aata hai.

### GET /:id | GET /by-location-id/L001

### PATCH /:id
Update name/code/companyId/type/city. 409 on duplicate.

### PATCH /:id/status | PATCH /:id/restore | DELETE /:id | DELETE /:id/permanent

---

## Department APIs

**Base:** `/api/v1/departments`
**Auth:** Required — Roles: SUPERADMIN, ADMIN (all endpoints)

### POST /
`departmentId` auto-generates ("D001", "D002"...).

```json
{
  "departmentName": "Human Resources",
  "departmentCode": "HR",
  "status": "ACTIVE"
}
```
- `departmentCode`: uppercase, unique, sirf letters/numbers/hyphen
- 409: duplicate name ya code

### GET /
Query params: `page`, `limit`, `isPagination`, `search` (name/code/ID), `status`, `includeDeleted`, `startDate`, `endDate`, `sortBy`, `sortOrder`.

### GET /:id | GET /by-department-id/D001

### PATCH /:id
Update name/code. 409 on duplicate.

### PATCH /:id/status
`{"status": "INACTIVE"}`

### PATCH /:id/restore | DELETE /:id | DELETE /:id/permanent

---

## Designation APIs

**Base:** `/api/v1/designations`
**Auth:** Required — Roles: SUPERADMIN, ADMIN (all endpoints)

### POST /
`designationId` auto-generates ("DG001", "DG002"...). `departmentId` = Department ka **UUID**.

```json
{
  "designationName": "HR Manager",
  "designationCode": "HR-MGR",
  "departmentId": "department-uuid-yahan",
  "status": "ACTIVE"
}
```
- 404: departmentId invalid ya department deleted
- 409: duplicate designationName ya designationCode
- Response me department populate hota hai (id, departmentId, name, code)

### GET /
Query params: `page`, `limit`, `isPagination`, `search` (name/code/ID/department-name/department-code), `departmentId` (UUID), `status`, `includeDeleted`, `startDate`, `endDate`, `sortBy`, `sortOrder`.

### GET /:id | GET /by-designation-id/DG001

### PATCH /:id
Update name/code/departmentId. 409 on duplicate.

### PATCH /:id/status
`{"status": "INACTIVE"}`

### PATCH /:id/restore | DELETE /:id | DELETE /:id/permanent
