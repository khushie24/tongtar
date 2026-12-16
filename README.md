# Driver Scheduler (MERN)

## Run it
Needs Node 20.11+ and MongoDB (local or Atlas).

    cd server
    npm install
    cp .env.example .env        # set JWT_SECRET and ADMIN_PASSWORD
    npm run seed -- --sample    # admin + made-up data; drop --sample for a clean start
    npm start                   # http://localhost:4000

In a second terminal:

    cd client
    npm install
    npm run dev                 # http://localhost:5173

For one server in production: `npm run build` in client, then `npm start` in server.

## Tests
`cd server && npm test` (downloads a temporary MongoDB). Or set TEST_MONGO_URI to a
disposable server; the `scheduler_test` database on it is dropped.
**These tests have not been run yet.**

## Included
Sign-in with admin / scheduler / viewer roles, drivers, vehicles, customers, day board with
drag and drop, double-booking checks, draft and confirmed trips, stale-edit protection,
live updates, change history, Excel import with confirmation, Excel export.

## Not built yet
- Job release by email, delivery status, driver acknowledgement, fallback, change notifications
- 2-4 week planning view, KPIs
- Reading the client's shorthand (needs real examples)
- AI assistance
- HQ integration or fleet status feeds
- User editing, deactivation and password reset screens

## Limits
- Trips cannot cross midnight.
- Run ONE server process: the double-booking lock is in memory.
- About 25-30 drivers are visible at once on a laptop screen; the rest scroll.
- Point-in-time recovery is a database setting (for example, Atlas continuous backup), not app code.
- Before going live: HTTPS, backups with a tested restore, stronger login rate limiting.
# tongtar
