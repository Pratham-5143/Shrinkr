const test = require('node:test');
const assert = require('node:assert/strict');
const { generateShortCode, ALPHABET, CODE_LENGTH } = require('../src/utils/shortCode');

test('generates URL-safe alphanumeric short codes of the expected length', () => {
  for (let index = 0; index < 100; index += 1) {
    const code = generateShortCode();
    assert.equal(code.length, CODE_LENGTH);
    assert.match(code, /^[A-Za-z0-9]+$/);
    assert.ok([...code].every((character) => ALPHABET.includes(character)));
  }
});
