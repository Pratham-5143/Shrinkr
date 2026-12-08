# Shrinkr — Long Links. Short Stories.

Shrinkr is an educational URL shortener built for the Ascent Labs Web Development and Designing internship, Level 2 Task 4. It creates shareable short links, redirects visitors to their destinations, and counts successful redirects.

> **Responsible use:** Use Shrinkr to share legitimate links. Malicious, deceptive, abusive, or unlawful links are not allowed. URL checks reduce obvious risks but do not detect phishing or malware. This is an internship project, not a production-grade public shortening service with comprehensive abuse detection.

## Features

- Shorten HTTP and HTTPS URLs with random or custom short codes.
- Persistent URL mappings in MongoDB through Mongoose.
- Public 302 redirects and atomic click counting.
- Private-by-default link dashboard, associated with a random browser identifier.
- Link creation date, last-visited date, search, sorting, refresh, copy feedback.
- Light and dark themes with saved browser preference.
- Responsive interface, keyboard focus styles, and reduced-motion support.
- Request validation, security headers, creation rate limiting, and generic server errors.

## Stack and architecture

- **Browser:** HTML, CSS, vanilla JavaScript, and Fetch.
- **Server:** Node.js and Express.
- **Data:** MongoDB Atlas and Mongoose.
- **Deployment:** Vercel's zero-configuration Express support.

The browser sends API requests to the same origin. Express serves the UI locally and implements API and redirect routes. Vercel serves `public/` assets from its CDN and runs the Express app exported from `src/index.js` as one serverless function. MongoDB Atlas—not the function's filesystem—stores mappings.

### Project structure

```text
public/
  assets/favicon.svg
  css/style.css
  js/app.js
  404.html
  index.html
src/
  app.js
  config/database.js
  index.js
  models/Url.js
  utils/shortCode.js
  utils/validation.js
tests/
  api.test.js
  shortCode.test.js
  validation.test.js
server.js
package.json
.env.example
README.md
WALKTHROUGH.md
```

## Requirements and local setup

Use Node.js 20 or later and npm. MongoDB Atlas credentials are not included; create your own database and connection string.

1. Install dependencies:

   ```sh
   npm install
   ```

2. Copy `.env.example` to `.env` and set your values:

   ```dotenv
   MONGODB_URI=mongodb+srv://<database-user>:<password>@<cluster-host>/shrinkr?retryWrites=true&w=majority
   BASE_URL=http://localhost:3000
   PORT=3000
   ```

   Replace the placeholders with your actual Atlas values. Do not commit `.env`.

3. Start locally:

   ```sh
   npm run dev
   ```

   Open `http://localhost:3000`. For a regular non-watch server use `npm start`.

4. Run automated tests:

   ```sh
   npm test
   ```

### MongoDB Atlas setup

1. Create a MongoDB Atlas project and cluster.
2. Create a database user with a strong password. Use the least privileges needed for the project database.
3. Add your development machine's current public IP to Atlas **Network Access**. For Vercel, allow only a supported static egress IP or private networking option if your Vercel plan/project provides one. Vercel does not give every deployment a fixed outbound IP by default. If you choose Atlas's `0.0.0.0/0` rule to make a small demo reachable, understand that it permits connection attempts from any internet address; use a strong unique database-user password, grant that user access only to the Shrinkr database, keep MongoDB authentication enabled, and restrict the rule later when you can use stable egress. Never treat the IP rule alone as database authentication.
4. Select **Connect → Drivers**, copy the Node.js connection string, replace its user/password placeholders, and use a database name such as `shrinkr`.
5. Put the URI in `.env` as `MONGODB_URI`. Never paste it into source files, screenshots, issue reports, or commits.
6. Start the server and check `GET /api/health`. It reports only whether the database is ready; it never returns connection details.

The Mongoose model declares a unique index on `shortCode`. Before a create/redirect API operation, the app connects and awaits `Url.init()` so Mongoose completes index initialization before the app relies on that unique constraint. In a brand-new database MongoDB creates the collection and index when first initialized.

## Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB Atlas connection string; keep secret. |
| `BASE_URL` | Yes in production | Public origin used to construct short links, e.g. `https://your-project.vercel.app`. Local development defaults to `http://localhost:3000`. |
| `PORT` | No | Local server port; defaults to `3000`. Vercel supplies its own serverless request handling. |

Production deliberately has no localhost short-link fallback: set `BASE_URL` to the actual HTTPS deployment origin in Vercel's project environment variables, then redeploy.

## API

JSON errors have the shape `{ "success": false, "error": "..." }`. Browser-owned routes require `X-Owner-Id`, a 64-character lowercase hexadecimal random identifier generated and stored by the frontend. The server never returns this identifier.

### `POST /api/shorten` — create a short link (201)

Headers: `Content-Type: application/json`, `X-Owner-Id: <browser identifier>`

Request:

```json
{
  "originalUrl": "https://github.com/topics/web-development",
  "customCode": "web-topics"
}
```

`customCode` is optional. Illustrative response (the actual host and generated code depend on configuration):

```json
{
  "success": true,
  "originalUrl": "https://github.com/topics/web-development",
  "shortCode": "web-topics",
  "shortUrl": "https://your-project.vercel.app/web-topics",
  "clicks": 0,
  "createdAt": "2026-01-15T10:00:00.000Z",
  "updatedAt": "2026-01-15T10:00:00.000Z",
  "lastVisitedAt": null
}
```

The dates and deployment hostname above are **illustrative sample output**, not test output or a real deployment URL.

### `GET /api/links` — list this browser's links (200)

Requires `X-Owner-Id`. The response contains only links whose stored `ownerId` matches the header. It never includes `ownerId`.

Illustrative request and response:

```http
GET /api/links HTTP/1.1
Host: localhost:3000
X-Owner-Id: <64 lowercase hexadecimal characters held by this browser>
```

```json
{
  "success": true,
  "links": [
    {
      "originalUrl": "https://github.com/topics/web-development",
      "shortCode": "web-topics",
      "shortUrl": "https://your-project.vercel.app/web-topics",
      "clicks": 0,
      "createdAt": "2026-01-15T10:00:00.000Z",
      "updatedAt": "2026-01-15T10:00:00.000Z",
      "lastVisitedAt": null
    }
  ]
}
```

This is illustrative output only. The base URL, code, dates, and browser identifier are not real project data or credentials.

### `GET /api/stats` — dashboard totals (200)

Requires `X-Owner-Id`. Returns the link count, click sum, and most visited link for that browser.

### `GET /api/health` — application/database readiness

Returns `200` with database `ready`, or `503` with database `unavailable`. Does not expose credentials or stack traces.

### `GET /:shortCode` — public redirect

Redirects an existing code with HTTP `302`, updates `clicks` with MongoDB's atomic `$inc`, sets `lastVisitedAt`, and sends no-cache headers. An unknown code returns the friendly 404 page. `HEAD /:shortCode` checks and returns the redirect without changing click data.

## Validation and code generation

Accepted destinations are trimmed HTTP/HTTPS URLs of at most 2,048 characters. The backend rejects malformed URLs, credentials, obvious localhost/private IP and local hostnames, and URLs on the configured Shrinkr origin. The app never fetches a destination URL. These checks are not a full phishing, malware, or DNS-rebinding defense.

Generated codes use Node's `crypto.randomInt()` to choose seven characters from a 62-character URL-safe alphabet. This yields about 42.6 bits of randomness. MongoDB's unique index is the final authority: if a generated code collides, the create operation is retried up to five times; exhaustion returns a retryable service error. A custom-code collision returns `409` and never overwrites the existing document.

Custom codes are 3–30 ASCII letters, digits, hyphens, or underscores. Codes are **case-sensitive** (`Notes` and `notes` are distinct), while reserved route names are rejected case-insensitively. API, static asset, health, and frontend route names are reserved.

## Data model and analytics

`Url` documents contain `originalUrl`, unique `shortCode`, `clicks` (default `0`), `ownerId`, optional `lastVisitedAt`, and Mongoose `createdAt`/`updatedAt` timestamps. The `ownerId` field is excluded from normal document selection and responses.

The browser creates a cryptographically random identifier and keeps it in LocalStorage. It is sent in an `X-Owner-Id` header—not a URL—to scope dashboard requests. This is lightweight browser-based ownership, **not authentication**: anyone who obtains the identifier can access that browser's link dashboard data. Clearing browser storage loses the identifier and therefore access to those links. Public short-link redirects do not require it.

Clicks mean successful short-link GET redirect requests, not unique human visitors. Bots, preview crawlers, and repeated requests can count. Copying, loading the dashboard, requesting stats, and HEAD requests do not count. No IP, location, or visitor fingerprint data is stored.

## Security notes and limitations

- Helmet security headers, 10 KB JSON request limit, input checks, and a creation rate limit of 10 requests per 15 minutes are enabled.
- Rate limiting uses an in-memory store. That is suitable only as a basic per-process guard; serverless instances and restarts do not share reliable counters. For a public production service, configure a distributed rate-limit store and add appropriate abuse detection.
- Validation cannot guarantee that a destination is safe; this project is not a phishing/malware scanner.
- Links do not expire and there is no user login, recovery, custom domain, or deletion feature.
- Anonymous browser ownership is a bearer-token convenience, not a complete access-control system.
- Automated tests use mocked model methods. They do **not** prove Atlas connectivity or production deployment.

## Tests and manual checks

`npm test` uses Node's built-in test runner to exercise URL and code validation, code shape, link creation, duplicate handling, collision retry, private dashboard listing, redirects, click updates, HEAD behavior, and database failure responses with an in-memory mock model.

Still requires manual verification with your own MongoDB Atlas database:

- Confirm `GET /api/health` reports ready and link data remains after restarting the server.
- Test browser-owner isolation in another browser profile and public redirects in a private window/device.
- Check Atlas's unique index and click values during simultaneous traffic if validating production behavior.
- Review mobile layout and clipboard permissions on your target devices.
- Verify the actual Vercel domain and configured `BASE_URL`.

No live database credentials, screenshots, or deployment are included.

## Vercel deployment

The current Vercel Express guide supports zero-configuration Express deployments. `src/index.js` is the recognized `src/index.js` entry and exports the Express app, while `server.js` is used only for local startup. Vercel serves files from `public/` through its CDN; `express.static()` is used for local development. No `vercel.json` is needed for this layout.

1. Verify the Atlas database user, its database permissions, and Atlas Network Access. Vercel must be able to reach Atlas; use a supported static egress/private-network option where available, or consciously accept the wider exposure of an Atlas `0.0.0.0/0` allow rule for this educational demo. A broad allow rule is not a substitute for a strong database user password and least-privilege access.
2. Import this repository into Vercel, or deploy it using the current Vercel CLI. Do not commit Vercel credentials.
3. In Vercel **Project → Settings → Environment Variables**, set `MONGODB_URI` to the secret Atlas connection string and `BASE_URL` to the public HTTPS origin assigned to this Vercel project. Add them to the environments you intend to deploy (Production, and Preview only if needed). Do not use the literal local development default for production. `PORT` is only for local use.
4. Save the settings and redeploy so the function receives the new environment. Test the homepage, `/api/health`, a created link, and the short link from a private window or another device. Confirm that the returned `shortUrl` uses the real deployment host.

Official deployment guidance: [Express on Vercel](https://vercel.com/docs/frameworks/backend/express). Vercel's function filesystem must not be used as persistent URL storage; this app stores mappings in MongoDB Atlas.

## Submission checklist

- [ ] Public GitHub repository named `AscentLabs_Shrinkr`
- [ ] Review README and walkthrough; remove no secrets into Git
- [ ] Working MongoDB Atlas connection and protected environment variables
- [ ] Working Vercel deployment and correct `BASE_URL`
- [ ] Test short links in private browsing and on another device
- [ ] Verify click counts, custom codes, duplicate handling, and HEAD behavior
- [ ] Test desktop and mobile layouts
- [ ] Add up to four genuine portfolio screenshots, if desired
- [ ] Prepare a LinkedIn post with your actual screenshots/demo; tag Ascent Labs and include `#AscentLabs`
- [ ] Complete the personal reflection in your own words
- [ ] Practice the technical walkthrough

No source push, deployment, social post, or internship submission is performed by this project setup.

## Screenshots and future improvements

**Screenshots:** Add genuine screenshots here after you run the application and verify it against your own database. None are included because no live app was available to capture.

Possible future work: deletion and account recovery, a distributed rate-limit store, configurable link expiration, abuse reporting/review, improved public analytics, and integration tests against a dedicated test database.
