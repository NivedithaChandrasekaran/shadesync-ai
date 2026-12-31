# ShadeSync AI

Stage 9 packages Virtual Try-On Studio, Shade Converter, Find My Shade, a local FastAPI worker and Express for use with a separate MongoDB replica set. The catalogue starts empty. Photo estimates work without products. Comparisons require verified D65-2 shades. Buy now links require a recent manual review of the exact Amazon India listing. No live listings are bundled.

## Windows 11 local setup

See [Windows instructions](WINDOWS.txt). Open Docker Desktop in Linux container mode, then run Start-ShadeSync.cmd from the extracted project. Stop-ShadeSync.cmd stops services while preserving the local volume. The same stack runs with `docker compose up --build --wait`. Compose publishes the app on 127.0.0.1 port 5173. MongoDB has no published port. The default frontend development command launches Compose when VITE_API_BASE is unset. Use `npm run preview:offline` for a design-only Vite preview with no environment file.

The local launcher imports digital references only into shadesync_local. Production refuses databases with development brands or reference shades. No test catalogue is imported by the live service.

## Manual local setup

Use Node 24, npm 11 and a MongoDB replica set with transactions, such as an Atlas development cluster. Choose a dedicated database. A standalone mongod cannot run these transactions.

1. In backend, run `npm ci`. Copy .env.example to .env. Set MONGODB_URI and a private JWT_SECRET generated with `node -p "require('crypto').randomBytes(48).toString('hex')"`. Keep APP_ORIGIN at http://127.0.0.1:5173 with no trailing slash.
2. Run `npm start` in backend. The API binds to 127.0.0.1 on port 4000.
3. In frontend, run `npm ci`. Put `VITE_API_BASE=/api` in .env.local and run `npm run dev -- --host 127.0.0.1 --strictPort`. Open http://127.0.0.1:5173. The Vite proxy forwards /api to port 4000. For offline design previews leave VITE_API_BASE unset and run npm run preview:offline.
4. Register a user. To grant administrator access, verify the account owner independently and check their ID in the users collection. From backend run `npm run admin -- ACCOUNT_ID EMAIL`. Existing sessions are revoked. Log back in and open Admin. Email ownership verification is manual.

For a hosted build, use HTTPS, NODE_ENV=production, the actual APP_ORIGIN and same-origin /api reverse proxy routing. Configure proxy and shared traffic limits before scaling beyond one instance. Credentials belong on the server. See [Deployment](DEPLOYMENT.md) for the single-host release, credentials, health checks and rollback.

## Checks

Install both sets of dependencies. In frontend run `npx playwright install chromium` or set CHROME_BIN to a compatible executable. Run `npm test` and `npm run build`. The browser suite uses ports 4310 and 4311 and simulated matching responses.

In backend run `npm test` for API/database integration and `npm run smoke` for the browser → Vite → Express → database test on ports 4314 and 4000. Both use disposable single-node replica sets. The test runner downloads MongoDB 7.0.24 on first use or accepts MONGOMS_SYSTEM_BINARY pointing to a compatible local mongod. No production credentials or data are needed.

After installing the vision environment and weights below, run `./scripts/verify.sh` from the repository root on Linux. Stop any local servers on ports 4000, 4310, 4311, 4314, 4315, 5173, 8010 and 8019 first. The script runs the Python, API and browser suites, builds the connected frontend and tests that build with a temporary database and a local vision worker.

The final check uses separate buyer and administrator browser sessions. It covers guest conversion, registration and login, budget persistence, consent, matching, virtual try-on, favourites, feedback review, PNG download, private preview storage, history removal and account deletion. It fails on unexpected browser errors or HTTP failures. The worker check sends four concurrent requests and then times 20 sequential analyses and renders to verify recovery. The reported latency and worker memory describe one local test image and machine.

Before public launch, verify physical swatches and listings, compare estimates and simulated coverage against real wear across skin depths, devices and lighting, and check keyboard and screen-reader use on target devices. Run capacity tests on the intended host. The automated checks use development examples and cannot establish real-world match accuracy.

See [API and database notes](backend/README.md).

## Enable shade comparison, analysis and virtual try-on

Use Linux with libseccomp.so.2, Python 3.12 and the local setup above. Keep the API and vision worker on the same host. In ai-service run the following commands.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python weights.py
.venv/bin/python -m pytest -q
```

Generate a separate random VISION_TOKEN of at least 32 characters and set the same value in the worker and backend environments. Keep it out of frontend files and Git. The default VISION_PORT is 8010. In ai-service run `.venv/bin/python server.py` with the token exported. Run the API with npm start. For cross-brand conversion, open /convert with VITE_API_BASE=/api. The worker calculates distances from catalogue measurements without receiving a photo. To also enable photo analysis, add VITE_ANALYSIS_ENABLED=true alongside VITE_API_BASE=/api in .env.local, restart Vite and open /find.

Run `npm run smoke -- --vision` from backend after installing all three services. This starts an isolated worker on 8019, a disposable MongoDB replica set, Express and Vite. Stop other services using ports 4000, 4314, 4315, 5173, 8010 and 8019 first. The smoke test supplies its own secrets and fixtures. See [validation notes](ai-service/README.md).

## Try a shade

Set VITE_MATCHING_ENABLED=true alongside VITE_API_BASE=/api in frontend/.env.local and restart Vite. Use the same local worker and API settings as above. No new packages or API keys are required. Enter a verified D65-2 shade through the catalogue before using /try-on. The smoke test uses a separate disposable catalogue.

1. Open /try-on or follow Try this shade from a result. Choose a single, front-facing portrait in soft daylight. You can reuse the photo in the current tab.
2. Select a product, shade and coverage. Confirm temporary processing and choose Apply shade.
3. Switch between Original, Applied, Split and Side by side. Pin the current shade, change the selection and apply again to compare two simulations. Reset clears the selection, pin and processing consent. Remove photo clears the local original.
4. Confirm a download to keep a PNG on your device. If signed in, you can separately save a preview to your account. Under My Profile, open Saved previews to view or delete it.

The simulation estimates appearance from a measured colour and an adjustable coverage setting. It has not been validated against actual product wear.

## Budgets and Amazon India

Find My Shade and Shade Converter show the closest measured colour and the cheapest in-budget pack separately. Compare the savings, size and change in colour distance before choosing. Use My Recommendations to refresh an opt-in search with the current profile budget. A guest budget lasts for the tab.

For a pilot, an administrator must record each shade-specific listing under Admin → offers. Confirm the product, selected shade, pack size, price and stock on Amazon India, record supporting evidence, and enter the time checked in UTC. Mark the listing verified and tick the confirmation box. Prices are entered in paise. A ₹500 pack costs 50000 paise. Reviews expire after 24 hours. Earlier offers without review evidence need a new review.

Links use the reviewed Amazon India ASIN. There is no scraping, automatic price feed, affiliate tracking or in-app checkout. This stage adds no service credentials or dependencies. The test suite inspects redirect responses without opening synthetic Amazon links. See [offer rules](backend/README.md) for the API contract.
