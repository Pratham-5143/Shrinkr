const net = require('node:net');

const MAX_URL_LENGTH = 2048;
const CUSTOM_CODE_PATTERN = /^[A-Za-z0-9_-]{3,30}$/;
const RESERVED_CODES = new Set([
  'api', 'assets', 'css', 'favicon', 'health', 'index', 'js', 'links',
  'robots', 'stats', 'shorten', 'src', 'www'
]);

function isPrivateIpv4(address) {
  const octets = address.split('.').map(Number);
  const [a, b] = octets;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19));
}

function isPrivateIpv6(address) {
  const normalized = address.toLowerCase().split('%')[0];
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd') ||
      /^fe[89ab]/.test(normalized) || normalized.startsWith('fec')) return true;
  const mapped = normalized.match(/::ffff:(?:(\d{1,3}(?:\.\d{1,3}){3})|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  if (!mapped) return false;
  if (mapped[1]) return isPrivateIpv4(mapped[1]);
  const high = parseInt(mapped[2], 16);
  const low = parseInt(mapped[3], 16);
  return isPrivateIpv4([high >> 8, high & 255, low >> 8, low & 255].join('.'));
}

function isBlockedHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') ||
      host.endsWith('.local') || host.endsWith('.internal') ||
      host.endsWith('.test') || host.endsWith('.invalid') || host.endsWith('.lan') ||
      host.endsWith('.home.arpa') || host.endsWith('.home') ||
      host.endsWith('.corp') || host.endsWith('.intranet')) return true;
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) return isPrivateIpv4(host);
  if (ipVersion === 6) return isPrivateIpv6(host);
  return false;
}

function validateOriginalUrl(value, baseUrl) {
  if (typeof value !== 'string') return { valid: false, message: 'Enter a URL.' };
  const input = value.trim();
  if (!input) return { valid: false, message: 'Enter a URL.' };
  if (input.length > MAX_URL_LENGTH) {
    return { valid: false, message: `URLs must be ${MAX_URL_LENGTH} characters or fewer.` };
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return { valid: false, message: 'Enter a valid, complete URL, including https:// or http://.' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { valid: false, message: 'Only HTTP and HTTPS links are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, message: 'URLs with embedded usernames or passwords are not allowed.' };
  }
  if (isBlockedHostname(parsed.hostname)) {
    return { valid: false, message: 'Local and private-network destinations are not allowed.' };
  }
  if (baseUrl && parsed.origin === baseUrl.origin) {
    return { valid: false, message: 'You cannot shorten a link to this Shrinkr domain.' };
  }
  return { valid: true, value: input };
}

function validateCustomCode(value) {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null };
  }
  if (typeof value !== 'string' || !CUSTOM_CODE_PATTERN.test(value)) {
    return { valid: false, message: 'Use 3–30 letters, numbers, hyphens or underscores.' };
  }
  if (RESERVED_CODES.has(value.toLowerCase())) {
    return { valid: false, message: 'That short code is reserved. Please choose another.' };
  }
  return { valid: true, value };
}

module.exports = {
  MAX_URL_LENGTH,
  CUSTOM_CODE_PATTERN,
  RESERVED_CODES,
  validateOriginalUrl,
  validateCustomCode,
  isBlockedHostname
};
