# CampusBite backend

The backend is Node.js/Express with PostgreSQL and Prisma. It includes the
shared student authentication and ordering API, staff order/canteen endpoints,
Socket.IO realtime updates, and administrator APIs.

## Run locally on macOS

From this directory:

```sh
npm install
npm run db:local:start
npm run migrate
```

The backend's ignored `.env` must contain a local `DATABASE_URL` and a
`JWT_SECRET` of at least 32 characters. Keep credentials private; do not paste
them into shell history or commit `.env`.

For a fresh database, initialize the sample campus and canteens once:

```sh
npm run seed
```

Then start the API:

```sh
npm run dev
```

Verify the server:

```sh
curl http://localhost:3000/health
curl http://localhost:3000/ready
```

`/health` checks the HTTP process. `/ready` also checks the PostgreSQL
connection. The local database command reuses a PostgreSQL server already
listening on the configured port; it does not stop or replace that server.

## Connect the seller app

For Android emulator:

```sh
cd "/Users/sameerrajak/Documents/Projects/CampusBite Seller/campus_seller"
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
```

For a physical Android phone over USB:

```sh
adb reverse tcp:3000 tcp:3000
cd "/Users/sameerrajak/Documents/Projects/CampusBite Seller/campus_seller"
flutter run --dart-define=API_BASE_URL=http://localhost:3000/api/v1
```

Both the student app and seller app need the same API URL to share orders.
Their normal default is the hosted API; use the local URL above when testing
this local backend.

## First owner account

Owner accounts are never created through a public API endpoint. To create or
reset the matching owner, set `OWNER_ACCOUNT_SETUP_NAME`,
`OWNER_ACCOUNT_SETUP_EMAIL`, `OWNER_ACCOUNT_SETUP_PASSWORD`, and a unique
`OWNER_ACCOUNT_SETUP_ID` (8-64 characters) in the private service environment,
then restart the API. Startup ensures `main-campus` exists, creates a
`SUPER_ADMIN` only when no owner exists, or resets the password of the matching
active owner; it refuses duplicate owners and email collisions. Remove the
setup variables after logs report `created` or `reset`. Seller accounts are
created later from the authenticated owner console.

Alternatively, create the initial owner from the private backend environment
with `npm run bootstrap:owner`; this command uses the `BOOTSTRAP_OWNER_*`
variables and does not expose a public setup route.

On an interactive backend shell, `node scripts/reset-owner-password.js`
prompts for an existing active owner's email and a new password without
echoing the password.

## Checks

```sh
npm test
npm run lint
```
