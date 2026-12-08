const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_URL_LENGTH,
  validateOriginalUrl,
  validateCustomCode
} = require('../src/utils/validation');

const baseUrl = new URL('https://shrinkr.example/');

test('accepts and trims valid HTTP and HTTPS URLs', () => {
  assert.deepEqual(validateOriginalUrl(' https://example.com/a?q=1 ', baseUrl), {
    valid: true,
    value: 'https://example.com/a?q=1'
  });
  assert.equal(validateOriginalUrl('http://example.org', baseUrl).valid, true);
});

test('rejects empty, malformed, unsupported and excessively long URLs', () => {
  for (const value of ['', '   ', 'not a url', 'javascript:alert(1)', 'ftp://example.com']) {
    assert.equal(validateOriginalUrl(value, baseUrl).valid, false, value);
  }
  assert.match(validateOriginalUrl(`https://example.com/${'a'.repeat(MAX_URL_LENGTH)}`, baseUrl).message, /2048/);
});

test('rejects credentials, local/private destinations and the Shrinkr origin', () => {
  for (const value of [
    'https://user:pass@example.com/',
    'http://127.0.0.1/admin',
    'http://10.2.3.4/',
    'http://[::1]/',
    'http://[::ffff:7f00:1]/',
    'http://router.local/',
    'https://shrinkr.example/a'
  ]) {
    assert.equal(validateOriginalUrl(value, baseUrl).valid, false, value);
  }
});

test('validates optional custom codes and reserves routes without case ambiguity', () => {
  assert.deepEqual(validateCustomCode(undefined), { valid: true, value: null });
  assert.equal(validateCustomCode('college-notes').valid, true);
  assert.equal(validateCustomCode('a_b').valid, true);
  for (const value of ['ab', 'a'.repeat(31), 'has space', 'bad!', 'API']) {
    assert.equal(validateCustomCode(value).valid, false, value);
  }
});
