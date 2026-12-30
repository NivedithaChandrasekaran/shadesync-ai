# ShadeSync deployment

Use one Linux x86-64 Docker service with a dedicated MongoDB replica set. Express serves the web build and API on the same HTTPS origin. The Python worker listens only on loopback port 8010. Sessions, uploads and rate limits assume a single instance. Do not run a second replica until pending uploads and rate limiting are shared or routed consistently.

## Release preparation

1. Follow README.md to install development dependencies and run `./scripts/verify.sh`. The last check starts the production entry point with a disposable database on the local test machine. It uses ports 4315 and 8010. It does not build the Docker image.
2. Review the model terms in ai-service/README.md. Before accepting customer photos, establish retention, deletion, backup and access policies. Use a test image for deployment verification.
3. Create a dedicated Atlas database user with readWrite only on the shadesync database. Configure the Atlas network access list for the host's outbound addresses. Use a TLS connection string with an explicit /shadesync database name. Store it in the hosting secret settings only. Keep local backend/.env separate.
4. For a Render pilot, select the GitHub deployment branch containing render.yaml in a new Blueprint. Check the free plan and region before applying. Enter MONGODB_URI when prompted. The Blueprint generates separate JWT_SECRET and VISION_TOKEN values. It uses RENDER_EXTERNAL_URL as the origin. For a custom domain set APP_ORIGIN to the exact HTTPS origin without a trailing slash. Use only the canonical URL for login and mutations.
5. Verify the provider permits worker isolation and startup, and that the memory limit supports the workload. The worker must stop if it cannot load seccomp. Never bypass isolation. If database access is initially blocked, update the Atlas allowlist with the service egress ranges and retry deployment.
6. Check that the public host uses a single trusted proxy hop that appends the client IP and prevents direct access to the service port. Adjust the deployment if the proxy topology differs. Review traffic and rate limiting before opening registration.

## Other Linux hosts

Build from the repository root with `docker build -t shadesync:pilot .`. Prepare a restricted environment file outside the repository containing APP_ORIGIN, MONGODB_URI, JWT_SECRET, VISION_TOKEN and PROXY_HOPS. Generate each secret independently with `openssl rand -hex 48`. Set PROXY_HOPS to 1 only behind a single trusted reverse proxy. The default is 0.

```sh
docker run -d --name shadesync --restart unless-stopped \
  --env-file /etc/shadesync/production.env \
  -p 127.0.0.1:10000:10000 shadesync:pilot
```

Terminate HTTPS at the proxy. Forward all paths, retain the original Origin header, replace incoming forwarding headers, allow multipart payloads up to 12 MiB and disable body logging and disk buffering for photo requests. The API limits photos to 10 MiB. Keep database credentials out of browser settings and logs.

## Verify and roll back

- Expect HTTP 200 on /health/ready after both the worker and database connect. /api/health/live checks the API only. Confirm direct navigation to /try-on loads the app and /api/missing returns a JSON 404.
- Register a temporary account over HTTPS, test sign-in, upload with consent, check deletion and remove the account. Check logs for unexpected errors and verify that no image content, cookies or tokens appear.
- For admin setup, independently verify the account owner. In the running container's backend directory run `node admin.js ACCOUNT_ID EMAIL` with the service environment. Sign in again. No default administrator is included.
- Keep the catalogue empty until measurements, shade identities and listing evidence have been reviewed. Test real-world match accuracy and capacity separately. The free pilot configuration has no validated production capacity.
- Record the deployed revision and confirm a database backup and restore path before updates. Automatic code deployments are disabled. If a release fails readiness or the buyer journey, redeploy the last healthy revision with its compatible configuration. If there is no healthy release, disable access until fixed. Code rollback does not restore deleted data.

Provider references include the [Render Blueprint specification](https://render.com/docs/blueprint-spec) and [Render environment variables](https://render.com/docs/environment-variables).
