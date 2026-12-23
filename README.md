# CampusBite

CampusBite is a Flutter campus food-ordering app backed by a Node.js/Express
API and PostgreSQL. It includes student accounts, canteens and menus, carts,
orders, pickup capacity, staff/admin APIs, notifications and payment-provider
endpoints.

## Run locally

Requirements: Node.js 20+, PostgreSQL 15+, Flutter SDK.

```sh
cd backend
npm ci
cp .env.example .env
```

Set `DATABASE_URL` to a local PostgreSQL database and replace `JWT_SECRET` with
a unique random value of at least 32 characters. Create the database/user if
needed:

```sh
createuser campusbite --pwprompt
createdb campusbite --owner=campusbite
```

Then initialize the database and start the API:

```sh
npm run migrate
npm run seed
npm run dev
```

For a local Docker Compose setup, first set the `POSTGRES_*` values and
`JWT_SECRET` in `backend/.env`, then run:

```sh
cd backend
docker compose up --build
```

Compose binds the API only to `127.0.0.1`; put it behind an HTTPS reverse
proxy before making it public. The Compose file is for local development, not
a production deployment recipe.

Liveness and database readiness checks are at `/health` and `/ready`. OpenAPI
JSON and Swagger UI are at `/openapi.json` and `/api-docs`.

To run the Flutter app, use another terminal:

```sh
cd ..
flutter pub get
flutter run
```

The app defaults to the test API at
`https://campusbite-api-wlmj.onrender.com/api/v1`. To use a local API, start the
backend and override `API_BASE_URL`. Android emulators must use the host-machine
alias:

```sh
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
```

For a physical phone connected over USB, forward the local API port with
`adb reverse tcp:3000 tcp:3000` and use
`--dart-define=API_BASE_URL=http://localhost:3000/api/v1`. A Play-Store build
must use a public HTTPS API URL. Configure `CORS_ORIGINS` for web clients.

## Backend capabilities

- Student registration/login, bcrypt password hashes, short-lived JWT access
  tokens and rotating, hashed refresh tokens.
- Profile management, password reset/change, account deactivation and
  campus-scoped user access.
- Canteen/menu search and pagination, carts, server-priced orders,
  idempotency keys, pickup-slot capacity, order history and cancellation.
- Staff/admin role checks, canteen assignments, menu/category/slot management,
  order workflows, dashboard and refund endpoints.
- Razorpay checkout-order, signature verification and webhook endpoints;
  Socket.IO order updates; optional SMTP, Cloudinary and FCM integrations.
- Prisma migrations, repeatable sample-data seeding, Vitest HTTP tests and
  automated linting.

## External services and release limitations

This repository is not yet a production-ready Play Store deployment. Before
launch:

- Configure Razorpay test credentials and integrate the Razorpay Flutter SDK
  in the app; the current Flutter checkout does not complete an online charge.
  Do not advertise UPI/card checkout as live until sandbox and refund flows
  have been tested end to end.
- Configure SMTP and a public HTTPS `APP_RESET_URL` for password-reset email.
  Configure Cloudinary for image uploads and FCM credentials for push delivery.
- Public registration creates `STUDENT` accounts only. There is no email
  verification flow; grant staff/admin roles out of band to trusted accounts.
- Use a managed PostgreSQL service, TLS termination, backups, secret rotation,
  monitoring and a shared rate-limit store before running multiple API
  instances. The included rate limiter is process-local.
- Replace the sample canteen/menu data with verified campus data and create
  real staff/admin accounts before launch.

Never commit `.env` or use the example JWT/database credentials in deployment.

## Render test deployment

The root [`render.yaml`](./render.yaml) defines a free Render web service and
PostgreSQL database for testing. To deploy it, push the project to a **private**
GitHub repository without committing `backend/.env`, then in Render choose
**New → Blueprint** and connect that repository. Review the resources before
confirming; the Blueprint generates the JWT secret, runs migrations, and seeds
sample canteens on its first successful deploy.

After deployment, copy the exact HTTPS URL shown by Render and build the Android
app with it:

```sh
flutter build apk --release \
  --dart-define=API_BASE_URL=https://YOUR-RENDER-SERVICE.onrender.com/api/v1
```

This is a **free test setup, not production hosting**: Render free web services
sleep when idle and can take about a minute to wake; the free PostgreSQL
database expires after 30 days. Its seeded menu is sample data, and the cloud
database starts without your laptop's user accounts. Upgrade to paid, durable
hosting and verify campus data, backups, payments and email before a Play Store
launch. See [Render's free-instance limits](https://render.com/docs/free).

## Backups

Set `DATABASE_URL` in the shell to the database being backed up; PostgreSQL
client tools do not read `backend/.env` automatically. Store backups outside
the app host and protect them as sensitive data.

```sh
pg_dump --format=custom --dbname "$DATABASE_URL" --file campusbite.dump
```

To restore, use an empty/maintenance database and understand that `--clean`
drops objects before restoring:

```sh
pg_restore --clean --if-exists --no-owner --dbname "$DATABASE_URL" campusbite.dump
```

## Verify

```sh
cd backend
npm test
npm run lint
cd ..
flutter analyze
flutter test
```
