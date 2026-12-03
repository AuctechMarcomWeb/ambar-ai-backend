# Amber AI Backend

Node.js + Express + PostgreSQL + Prisma ORM backend with JWT authentication, email OTP, role-based access control and user management.

---

## Tech Stack

| Technology | Version | Purpose |
|------------|---------|---------|
| Node.js | 22.x | Runtime |
| Express.js | 5.x | HTTP framework |
| PostgreSQL | 16+ | Database |
| Prisma ORM | 6.19.x | Database ORM |
| JWT (jsonwebtoken) | 9.x | Authentication |
| Nodemailer | 6.x | Email delivery |
| Cloudinary | 2.x | File storage |
| Multer | 2.x | File uploads |
| Zod | 3.x | Input validation |
| Helmet | 8.x | Security headers |
| Firebase Admin | 13.x | Push notifications |

---

## Prerequisites

- Node.js 22+
- npm 11+
- PostgreSQL 15+ (Neon or VPS)
- SMTP server (Gmail or custom)
- Cloudinary account (optional)
- Firebase project (optional)

---

## Quick Start

### 1. Configure Environment

```bash
cp .env.example .env
```

Fill in the required values in `.env`:

```env
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
JWT_SECRET=your-long-random-secret-min-32-chars
SMTP_HOST=smtp.gmail.com
SMTP_USER=your@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=Amber AI <your@gmail.com>
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Generate Prisma Client

```bash
npm run db:generate
```

### 4. Apply Database Migrations

**Development (creates migration files):**
```bash
npm run db:migrate
```

**Production (applies existing migrations only):**
```bash
npm run db:deploy
```

### 5. Create Initial SUPERADMIN Account

Set seed variables in `.env`:
```env
SEED_SUPERADMIN_NAME=Your Name
SEED_SUPERADMIN_EMAIL=superadmin@company.com
SEED_SUPERADMIN_PHONE=9876543210
SEED_SUPERADMIN_GENDER=MALE
SEED_SUPERADMIN_PASSWORD=YourSecurePassword@2026
```

Then run:
```bash
npm run seed
```

### 6. Start the Server

```bash
# Development (with hot reload)
npm run dev

# Production
npm start
```

The server starts on `http://localhost:5000`.

Health check: `http://localhost:5000/api/v1/health`

---

## NPM Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start with Nodemon (hot reload) |
| `npm start` | Start production server |
| `npm run build` | Generate Prisma Client |
| `npm test` | Run unit tests |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:migrate` | Create and apply dev migrations |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:studio` | Open Prisma Studio (database GUI) |
| `npm run db:validate` | Validate Prisma schema |
| `npm run seed` | Create initial SUPERADMIN account |

---

## Project Structure

```
backend/
├── config/          # DB (Prisma), env, cloudinary, mailer, firebase
├── controllers/     # Saara business logic (auth + user)
├── docs/            # API documentation
├── generated/       # Prisma generated client (not committed)
├── middleware/       # Auth, roles, validation, errors, rate limit
├── postman/         # Postman collection
├── prisma/          # schema.prisma + seed.js
├── routes/          # Express routers (index, auth, user)
├── scripts/         # CLI utilities
├── templates/       # Email HTML templates
├── tests/           # Unit tests
├── utils/           # Chhote reusable helpers
├── validators/      # Zod schemas
├── app.js           # Express app config
└── index.js         # Server entry point
```

**Flow:** `index.js` → `app.js` → `routes/` → `controllers/` (main logic) → Prisma → PostgreSQL

---

## Roles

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

## API Base URL

`http://localhost:5000/api/v1`

For full API reference see [docs/API_DOCUMENTATION.md](./docs/API_DOCUMENTATION.md).

---

## Postman Collection

Import `postman/collection.json` into Postman.

Collection variables are pre-configured:
- `baseUrl` → `http://localhost:5000/api/v1`
- `accessToken` → auto-captured after login
- `userId` → auto-captured after create/login
- `userUuid` → auto-captured after create/login
- `challengeId` → auto-captured after OTP send
- `resetToken` → auto-captured after OTP verify

---

## Security Checklist

- [ ] Replace plaintext passwords with bcrypt/Argon2 before production
- [ ] Generate a strong `JWT_SECRET` (min 32 random chars)
- [ ] Enable HTTPS via Nginx or cloud load balancer
- [ ] Never commit `.env` to Git
- [ ] Review rate limits for your expected traffic
- [ ] Run `npm audit fix` to address known vulnerabilities

### ⚠️ Plaintext Password Warning

The current implementation stores passwords as plaintext as explicitly requested for development. **This must not be used in production.**

Before production deployment:
1. `npm install bcrypt`
2. Update `utils/generatePassword.js`:
   - `hashPassword`: use `bcrypt.hash(password, 12)`
   - `verifyPassword`: use `bcrypt.compare(plaintext, stored)`
3. Run a migration to re-hash existing passwords

---

## VPS Deployment (Future)

To migrate from Neon to self-managed VPS PostgreSQL:

1. Install PostgreSQL 16 on Ubuntu VPS
2. Create database and user
3. Update `.env`:
   ```env
   DATABASE_URL=postgresql://user:pass@localhost:5432/amberai
   ```
4. Run `npm run db:deploy`
5. Use PM2 for process management:
   ```bash
   pm2 start index.js --name amber-ai
   pm2 save
   ```
6. Configure Nginx as reverse proxy for port 5000

No application code changes are needed.

---

## Multi-device FCM Note

The current implementation stores one FCM token per user. For multi-device support, a separate `DeviceToken` model will be required (linking userId to multiple tokens).

---

## License

ISC
