const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createApp } = require('../src/app');

function query(value) {
  return {
    select() { return this; },
    sort() { return this; },
    lean() { return Promise.resolve(value); },
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

function makeUrlModel() {
  const records = new Map();
  return {
    records,
    async init() {},
    async create(input) {
      if (records.has(input.shortCode)) {
        const error = new Error('duplicate key');
        error.code = 11000;
        throw error;
      }
      const record = {
        ...input,
        clicks: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastVisitedAt: null
      };
      records.set(input.shortCode, record);
      return record;
    },
    find(filter) {
      return query([...records.values()].filter((record) => record.ownerId === filter.ownerId));
    },
    findOne(filter) {
      const matches = [...records.values()].filter((record) =>
        Object.entries(filter).every(([key, value]) => record[key] === value)
      );
      return query(matches.sort((a, b) => b.clicks - a.clicks || b.createdAt - a.createdAt)[0] || null);
    },
    findOneAndUpdate(filter, update) {
      const record = records.get(filter.shortCode);
      if (!record) return query(null);
      record.clicks += update.$inc.clicks;
      record.lastVisitedAt = update.$set.lastVisitedAt;
      return query(record);
    },
    async aggregate(pipeline) {
      const ownerId = pipeline[0].$match.ownerId;
      const values = [...records.values()].filter((record) => record.ownerId === ownerId);
      return values.length ? [{
        totalLinks: values.length,
        totalClicks: values.reduce((sum, item) => sum + item.clicks, 0)
      }] : [];
    }
  };
}

async function startTestServer({ model, connectDb, generateCode }) {
  const server = createServer(createApp({ Url: model, connectDb, generateCode }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()))
  };
}

const ownerA = 'a'.repeat(64);
const ownerB = 'b'.repeat(64);

test('creates, isolates and redirects links while HEAD and dashboard reads do not count', async (t) => {
  process.env.BASE_URL = 'https://shrinkr.example/';
  const model = makeUrlModel();
  let nextCode = 'Ab3xY9z';
  const server = await startTestServer({
    model,
    connectDb: async () => {},
    generateCode: () => nextCode
  });
  t.after(() => server.close());

  const created = await fetch(`${server.base}/api/shorten`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Id': ownerA },
    body: JSON.stringify({ originalUrl: 'https://example.com/hello' })
  });
  assert.equal(created.status, 201);
  const link = await created.json();
  assert.equal(link.shortCode, nextCode);
  assert.equal(link.clicks, 0);
  assert.equal('ownerId' in link, false);

  const privateList = await fetch(`${server.base}/api/links`, {
    headers: { 'X-Owner-Id': ownerB }
  });
  assert.deepEqual((await privateList.json()).links, []);

  const head = await fetch(`${server.base}/${nextCode}`, { method: 'HEAD', redirect: 'manual' });
  assert.equal(head.status, 302);
  assert.equal(model.records.get(nextCode).clicks, 0);

  const dashboard = await fetch(`${server.base}/api/links`, {
    headers: { 'X-Owner-Id': ownerA }
  });
  assert.equal((await dashboard.json()).links[0].clicks, 0);

  const firstVisit = await fetch(`${server.base}/${nextCode}`, { redirect: 'manual' });
  const secondVisit = await fetch(`${server.base}/${nextCode}`, { redirect: 'manual' });
  assert.equal(firstVisit.status, 302);
  assert.equal(firstVisit.headers.get('location'), 'https://example.com/hello');
  assert.equal(secondVisit.status, 302);
  assert.equal(model.records.get(nextCode).clicks, 2);
  assert.equal(firstVisit.headers.get('cache-control').includes('no-store'), true);

  await Promise.all(Array.from({ length: 12 }, () =>
    fetch(`${server.base}/${nextCode}`, { redirect: 'manual' })));
  assert.equal(model.records.get(nextCode).clicks, 14);

  const stats = await fetch(`${server.base}/api/stats`, {
    headers: { 'X-Owner-Id': ownerA }
  });
  assert.equal((await stats.json()).totalClicks, 14);
  const otherStats = await fetch(`${server.base}/api/stats`, {
    headers: { 'X-Owner-Id': ownerB }
  });
  assert.equal((await otherStats.json()).totalLinks, 0);
});

test('returns conflict for duplicate custom codes and retries random collisions', async (t) => {
  process.env.BASE_URL = 'https://shrinkr.example/';
  const model = makeUrlModel();
  model.records.set('taken', {
    originalUrl: 'https://example.com/old',
    shortCode: 'taken',
    ownerId: ownerA,
    clicks: 0,
    createdAt: new Date()
  });
  const generated = ['taken', 'fresh77'];
  const server = await startTestServer({
    model,
    connectDb: async () => {},
    generateCode: () => generated.shift()
  });
  t.after(() => server.close());

  const post = (body) => fetch(`${server.base}/api/shorten`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Id': ownerA },
    body: JSON.stringify(body)
  });
  const duplicate = await post({ originalUrl: 'https://example.com/new', customCode: 'taken' });
  assert.equal(duplicate.status, 409);

  const generatedLink = await post({ originalUrl: 'https://example.com/new' });
  assert.equal(generatedLink.status, 201);
  assert.equal((await generatedLink.json()).shortCode, 'fresh77');
  assert.equal(model.records.get('taken').originalUrl, 'https://example.com/old');

  const caseDistinct = await post({
    originalUrl: 'https://example.com/case-sensitive',
    customCode: 'Taken'
  });
  assert.equal(caseDistinct.status, 201);
  assert.equal((await caseDistinct.json()).shortCode, 'Taken');
});

test('rejects malformed JSON with a client error', async (t) => {
  const server = await startTestServer({
    model: makeUrlModel(),
    connectDb: async () => {}
  });
  t.after(() => server.close());
  const response = await fetch(`${server.base}/api/shorten`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Id': ownerA },
    body: '{"originalUrl":'
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid JSON/);
});

test('returns 404 for an unknown short code and 503 when database access fails', async (t) => {
  const model = makeUrlModel();
  const healthyServer = await startTestServer({
    model,
    connectDb: async () => {}
  });
  t.after(() => healthyServer.close());

  const unknown = await fetch(`${healthyServer.base}/no-such-code`, { redirect: 'manual' });
  assert.equal(unknown.status, 404);

  const unavailableServer = await startTestServer({
    model,
    connectDb: async () => { throw new Error('private database connection detail'); }
  });
  t.after(() => unavailableServer.close());
  const unavailable = await fetch(`${unavailableServer.base}/api/links`, {
    headers: { 'X-Owner-Id': ownerA }
  });
  assert.equal(unavailable.status, 503);
  const payload = await unavailable.json();
  assert.doesNotMatch(JSON.stringify(payload), /private database connection detail/);
});

test('requires a public HTTPS base URL in production', async (t) => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalBaseUrl = process.env.BASE_URL;
  process.env.NODE_ENV = 'production';
  process.env.BASE_URL = 'http://localhost:3000';
  t.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalBaseUrl === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = originalBaseUrl;
  });

  const server = await startTestServer({
    model: makeUrlModel(),
    connectDb: async () => {}
  });
  t.after(() => server.close());
  const response = await fetch(`${server.base}/api/shorten`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Owner-Id': ownerA },
    body: JSON.stringify({ originalUrl: 'https://example.com/page' })
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /public HTTPS origin/);
});
