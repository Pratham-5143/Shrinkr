# Shrinkr technical walkthrough

This guide describes the app in plain language. The personal reflection at the end is a template; fill it with what you actually did and observed.

## How the application works

1. The browser validates the form for a helpful experience and sends `POST /api/shorten` with JSON and an `X-Owner-Id` header.
2. Express validates the owner identifier, destination URL and optional custom code. It rejects invalid protocols, credentials, oversized inputs, obvious local/private destinations, and Shrinkr's own origin.
3. The server connects to MongoDB Atlas, waits for the Mongoose model's indexes, and inserts a document. The database's unique index prevents two records from claiming the same short code.
4. The frontend displays the returned short link and refreshes the browser owner's links and stats.
5. A visitor opens `GET /:shortCode`. Express finds that record and atomically increments the click value using `$inc` before returning an HTTP `302` redirect. A `HEAD` request checks the mapping without incrementing it.

The destination is never fetched by the Shrinkr backend; it is sent to the visitor's browser as a redirect.

## Important files and functions

- `public/index.html`: accessible form, dashboard, navigation and footer.
- `public/css/style.css`: responsive layout, colors, theme variants, focus states and reduced-motion rules.
- `public/js/app.js`: browser identifier, API calls, form submission, safe DOM rendering, copy feedback, search/sort, theme and dashboard refresh.
- `src/app.js`: Express app, app factory, API endpoints, rate limiter, redirection and error handling. `createApp()` accepts model/connection dependencies so API behavior can be tested with mocks; the module also exports a ready-to-run app for Vercel.
- `src/index.js`: re-exports the same Express app for Vercel's Express runtime.
- `server.js`: loads local `.env` values and starts the Express listener.
- `src/config/database.js`: reuses a Mongoose connection promise/cache across warm function invocations.
- `src/models/Url.js`: schema, timestamps, required fields and unique `shortCode` index.
- `src/utils/validation.js`: URL and custom-code validation.
- `src/utils/shortCode.js`: cryptographic random seven-character codes.
- `tests/`: Node built-in unit/API tests with a mocked data model; these do not connect to Atlas.
- `.env.example`: variable names and placeholders, not actual credentials.

## Concepts

### Node.js, Express, MongoDB, Atlas and Mongoose

- **Node.js** runs JavaScript outside the browser, including this server.
- **Express** is a Node.js framework that maps HTTP methods and paths to middleware and route handlers.
- **MongoDB** is a document database. A URL mapping is stored as one document.
- **MongoDB Atlas** is MongoDB's managed cloud database service; it allows a deployed function to use persistent data.
- **Mongoose** is a library that defines document schemas, validates model data and connects application code to MongoDB.

### Frontend, REST and HTTP methods

The frontend is HTML, CSS and browser JavaScript. It uses `fetch()` to call the backend on the same origin. A **REST API** exposes resources through HTTP routes. Here, `POST /api/shorten` sends data to create a mapping, while `GET /api/links` reads the current browser's mappings and `GET /api/stats` reads their aggregate statistics. `GET /:shortCode` is a public redirect route.

### Random and custom codes

`shortCode.js` uses Node's built-in `crypto.randomInt()` for each of seven characters chosen from letters and digits. `randomInt` avoids the modulo bias that can result from reducing arbitrary random bytes. The approximate code space is `62^7`.

Custom codes accept 3–30 letters, digits, hyphens and underscores. They are case-sensitive. Reserved application names are blocked without case distinction. A custom code can be memorable; uniqueness is still enforced by MongoDB.

The model declares a unique database index on `shortCode`. Application-side checks alone could race: two requests might both see an unused code. The database index arbitrates concurrent inserts. If a random generated code collides, the API retries a limited number of times; duplicate custom codes receive a `409` response.

### URL validation

The backend parses the submitted value with the standard `URL` class, checks HTTP or HTTPS only, blocks embedded credentials, checks length, and rejects obvious local/private addresses and the configured Shrinkr origin. The frontend repeats basic checks only to help users; the backend remains authoritative. The server does not make an outbound request to a submitted URL. Validation is not a malware or phishing scanner and is not a complete defense against every DNS or abuse scenario.

### Redirects and click tracking

HTTP `301` means permanent and can be cached aggressively. HTTP `302` is temporary and is a better fit here because a browser is less likely to reuse a cached response instead of reaching the server. The redirect sends no-cache headers as well.

For a GET redirect, MongoDB performs one `findOneAndUpdate` with `$inc: { clicks: 1 }` and sets `lastVisitedAt`. `$inc` is atomic: simultaneous updates are applied without one request overwriting another's count. The count measures redirect requests, not unique people; bot and link-preview requests can count. HEAD requests, copies and dashboard loads do not increment the count.

### Browser identifier and LocalStorage

The frontend creates 32 random bytes with the browser's Web Crypto API and stores the hexadecimal identifier in LocalStorage. It passes the value in an `X-Owner-Id` header. The API filters link and stats queries to this identifier and does not expose it in responses.

This is not a login system. The identifier is a bearer credential: someone who obtains it can read that browser's dashboard data. Clearing LocalStorage loses access. LocalStorage is not a database for public short links because it is browser-local, can be erased, and cannot provide a shared redirect mapping to other people or devices. MongoDB Atlas provides the shared persistent mapping instead.

### Environment variables and Vercel

`MONGODB_URI` contains database connection information and must not be committed. `.env` is local-only; Vercel environment variables provide the deployed values. `BASE_URL` tells the API which public origin to use when returning short links.

Vercel recognizes `src/index.js` as an Express app entry and exports it as a serverless function. It serves static files from `public/`; the app's `express.static()` is for local execution. Vercel's function filesystem is not persistent storage, which is why the URL documents live in MongoDB Atlas. This repo has no `vercel.json` because the current Express deployment guidance does not require one for this layout.

### Limits of this educational implementation

The owner token is a lightweight browser association, not strong user authentication. The rate limiter is process-memory based and does not share state across serverless instances. URL checks do not detect malicious destinations. The application has no broad abuse-prevention service, account recovery, or visitor identity tracking. Do not present it as a hardened public shortening platform.

## Twenty practice questions

1. **What is Node.js?** A runtime that lets JavaScript run on a server or computer outside a web browser.
2. **What does Express do?** It provides route and middleware tools for handling HTTP requests in Node.js.
3. **What is MongoDB?** A database that stores data as flexible documents.
4. **Why use MongoDB Atlas?** It provides a managed database that remains available outside a local app process.
5. **What is Mongoose?** A Node.js library for defining MongoDB schemas and working with model documents.
6. **How does the frontend call the backend?** It uses `fetch()` to send same-origin HTTP requests and reads JSON responses.
7. **What is a REST API?** A set of HTTP routes that lets clients create or read application resources.
8. **Why is link creation a POST?** It creates a new mapping and sends its input in a request body.
9. **Why is listing links a GET?** It reads existing resources without creating one.
10. **How is a random code made?** Seven characters are selected with Node's cryptographic `randomInt()` function.
11. **How does the unique index help?** MongoDB rejects duplicate short codes, including collisions between simultaneous requests.
12. **What happens when a generated code collides?** The server retries a few times, then returns a helpful error if collisions keep occurring.
13. **How does URL validation work?** The server parses the value and enforces protocol, length, credential, host and own-domain checks.
14. **Does Shrinkr visit the destination?** No. It sends a redirect response; the visitor's browser opens the destination.
15. **Why use 302 rather than 301?** A 302 is temporary and is less likely to be cached permanently, helping each redirect reach the click counter.
16. **How are clicks counted?** A database `findOneAndUpdate` increments the record on each successful GET redirect.
17. **Why use atomic `$inc`?** Concurrent requests can increment the counter without losing one another's updates.
18. **How do custom codes work?** The user provides an allowed code; the unique index checks it, and duplicate codes return a conflict.
19. **Why use environment variables?** They keep machine-specific settings and database credentials out of tracked source code.
20. **What does anonymous ownership mean here?** A browser-stored random bearer identifier scopes dashboard data, but it does not provide proper login or account recovery.

## Personal reflection template

Complete this in your own words after you have built and tested the project. Keep only statements that match your actual experience.

- **What I implemented:** [Describe the parts you personally completed.]
- **A technical decision I made and why:** [Use a real example.]
- **A challenge I actually encountered:** [Describe what happened and how you addressed it.]
- **What I tested:** [List checks you personally ran; distinguish mocks from Atlas/Vercel testing.]
- **What I learned:** [Your genuine takeaways.]
- **What I would improve next:** [An honest next step.]

Do not submit this template unchanged as a personal reflection.

## LinkedIn post starter

Use only after the app is actually working on your deployment. Replace every bracketed item with something true, attach genuine screenshots or a demo, and remove any claim you have not verified.

> I’m happy to share **Shrinkr**, my final project for the Ascent Labs Web Development and Designing internship (Level 2 Task 4).
>
> Shrinkr turns long links into shareable short links and tracks redirect requests. I built it with [the parts you personally implemented] using Node.js, Express, MongoDB Atlas, and a responsive vanilla JavaScript frontend.
>
> One thing I learned while working on it: [your real takeaway]. I tested [the actual checks you performed]. [Mention an honest limitation or next improvement.]
>
> [Add your genuine project link or demo URL after deployment.]  
> Thank you, Ascent Labs, for the learning opportunity.  
> #AscentLabs #WebDevelopment #NodeJS #MongoDB
