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

The first-owner API is locked unless `OWNER_BOOTSTRAP_KEY` is configured on the
backend. Set a private random value of at least 32 characters in the backend's
ignored `.env`, restart the API, then enter that key in the app's one-time
**Owner setup** form. Do not put this key in source control or share it with
sellers. Remove it from the server environment and restart the API after the
first owner is created. The API also permanently blocks setup once an owner
exists. Seller accounts are created later from the authenticated owner console.

Alternatively, create the initial owner from the private backend environment
with `npm run bootstrap:owner`; this command uses the `BOOTSTRAP_OWNER_*`
variables and does not expose a public setup route.

To reset an existing active owner's password when email recovery is unavailable,
run `node scripts/reset-owner-password.js` in the backend's interactive Render
Shell. On plans without Shell, set `OWNER_PASSWORD_RESET_EMAIL`,
`OWNER_PASSWORD_RESET_PASSWORD`, and a unique `OWNER_PASSWORD_RESET_ID` (8-64
letters, numbers, dots, underscores or hyphens) in the service environment and
deploy. Startup applies that request once and records its ID in the database;
remove all three variables after a successful reset. Both methods only update
an existing active `SUPER_ADMIN` account and invalidate its active sessions.

## Checks

```sh
npm test
npm run lint
```
