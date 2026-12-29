# ShadeSync AI

Stage 2 frontend. Use Node 24 and npm 11 from the frontend directory.

```sh
npm ci
npm run dev
```

The default build keeps photos in the browser tab. Guest budget is stored in sessionStorage. No verified products, model outputs, credentials or external purchase URLs are embedded. The homepage portrait is a generated illustration.

## Checks

```sh
npx playwright install chromium
npm test
npm run build
npm run preview
```

Set CHROME_BIN to an existing compatible Chromium binary as an alternative to downloading Chromium. Playwright launches two local servers on ports 4310 and 4311. Only the tests intercept API requests on the second server. The simulated response tests comparison controls, not image processing.

## Integration boundary

Leave VITE_API_BASE unset until the backend is implemented. Use /api with same-origin routing once available. Configure SPA rewrites to index.html except for the API and assets. Never place secrets in client environment variables. API responses should wrap payloads in data, except for PNG render bytes and empty 204 responses. The expected fields and paths are in src/services/api.js, src/components/Controls.jsx and src/pages. IDs in client responses use id. Offer prices use integer paise.

Before activating connected mode, implement server-side role and ownership enforcement, session lifecycle and CSRF protections, upload safety and deletion, verified data checks and exact offer redirects. Update preview privacy disclosures before enabling processing. Confirm all contracts against the running services. The UI guard alone cannot protect administrative data.
