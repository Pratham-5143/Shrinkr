const OWNER_KEY = 'shrinkr-owner-id';
const THEME_KEY = 'shrinkr-theme';
const form = document.querySelector('#shorten-form');
const longUrlInput = document.querySelector('#long-url');
const customCodeInput = document.querySelector('#custom-code');
const formError = document.querySelector('#form-error');
const resultCard = document.querySelector('#result-card');
const resultLink = document.querySelector('#result-link');
const resultOriginal = document.querySelector('#result-original');
const openResult = document.querySelector('#open-result');
const linksList = document.querySelector('#links-list');
const toast = document.querySelector('#toast');
let links = [];
let toastTimer;

function createOwnerId() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function ownerId() {
  let value = localStorage.getItem(OWNER_KEY);
  if (!value) {
    value = createOwnerId();
    localStorage.setItem(OWNER_KEY, value);
  }
  return value;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Owner-Id': ownerId(),
      ...options.headers
    }
  });
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

async function copyText(value) {
  try {
    if (!navigator.clipboard || !window.isSecureContext) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(value);
    showToast('Link copied to clipboard.');
  } catch {
    showToast('Copy failed. Select and copy the link instead.');
  }
}

function safeExternalUrl(value) {
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

function formatDate(value) {
  if (!value) return 'Just created';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value));
}

function renderLinks() {
  const query = document.querySelector('#search-input').value.trim().toLowerCase();
  const sorting = document.querySelector('#sort-select').value;
  const shown = links.filter((link) =>
    link.originalUrl.toLowerCase().includes(query) || link.shortCode.toLowerCase().includes(query)
  );
  shown.sort((a, b) => {
    if (sorting === 'oldest') return new Date(a.createdAt) - new Date(b.createdAt);
    if (sorting === 'most') return b.clicks - a.clicks;
    if (sorting === 'least') return a.clicks - b.clicks;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  document.querySelector('#links-count').textContent = `${shown.length} ${shown.length === 1 ? 'link' : 'links'}`;
  linksList.replaceChildren();
  if (!shown.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const icon = document.createElement('span');
    icon.className = 'empty-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '↗';
    const title = document.createElement('strong');
    title.textContent = query ? 'No matching links' : 'Your link collection is waiting';
    const note = document.createElement('p');
    note.textContent = query ? 'Try another URL or short code.' : 'Shorten your first link above and it will show up here.';
    empty.append(icon, title, note);
    linksList.append(empty);
    return;
  }

  for (const link of shown) {
    const shortUrl = safeExternalUrl(link.shortUrl);
    const originalUrl = safeExternalUrl(link.originalUrl);
    if (!shortUrl || !originalUrl) continue;

    const row = document.createElement('article');
    row.className = 'link-row';
    const destination = document.createElement('div');
    destination.className = 'link-destination';
    const destinationAnchor = document.createElement('a');
    destinationAnchor.href = originalUrl;
    destinationAnchor.target = '_blank';
    destinationAnchor.rel = 'noopener noreferrer';
    destinationAnchor.title = link.originalUrl;
    destinationAnchor.textContent = link.originalUrl;
    const created = document.createElement('span');
    created.textContent = `Created ${formatDate(link.createdAt)}${link.lastVisitedAt ? ` · Last visited ${formatDate(link.lastVisitedAt)}` : ''}`;
    destination.append(destinationAnchor, created);

    const shortAnchor = document.createElement('a');
    shortAnchor.className = 'link-short';
    shortAnchor.href = shortUrl;
    shortAnchor.target = '_blank';
    shortAnchor.rel = 'noopener noreferrer';
    shortAnchor.textContent = new URL(shortUrl).host + new URL(shortUrl).pathname;

    const clickCount = document.createElement('span');
    clickCount.className = 'link-clicks';
    clickCount.textContent = `${link.clicks} ${link.clicks === 1 ? 'click' : 'clicks'}`;
    const date = document.createElement('span');
    date.className = 'link-date';
    date.textContent = formatDate(link.createdAt);

    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const copyButton = document.createElement('button');
    copyButton.className = 'row-action';
    copyButton.type = 'button';
    copyButton.textContent = 'Copy';
    copyButton.setAttribute('aria-label', `Copy ${link.shortCode}`);
    copyButton.addEventListener('click', () => copyText(link.shortUrl));
    const openAnchor = document.createElement('a');
    openAnchor.className = 'row-action';
    openAnchor.href = shortUrl;
    openAnchor.target = '_blank';
    openAnchor.rel = 'noopener noreferrer';
    openAnchor.textContent = 'Open';
    openAnchor.setAttribute('aria-label', `Open ${link.shortCode}`);
    actions.append(copyButton, openAnchor);
    row.append(destination, shortAnchor, clickCount, date, actions);
    linksList.append(row);
  }
}

function renderStats(stats) {
  document.querySelector('#total-links').textContent = stats.totalLinks.toLocaleString();
  document.querySelector('#total-clicks').textContent = stats.totalClicks.toLocaleString();
  document.querySelector('#most-visited').textContent = stats.mostVisited ? stats.mostVisited.shortCode : '—';
  document.querySelector('#most-visited-count').textContent = stats.mostVisited
    ? `${stats.mostVisited.clicks.toLocaleString()} successful redirects`
    : 'your top-performing link';
}

async function refreshDashboard() {
  const button = document.querySelector('#refresh-button');
  button.disabled = true;
  try {
    const [linksData, stats] = await Promise.all([api('/api/links'), api('/api/stats')]);
    links = linksData.links;
    renderStats(stats);
    renderLinks();
  } catch (error) {
    linksList.replaceChildren();
    const state = document.createElement('div');
    state.className = 'empty-state error-state';
    const title = document.createElement('strong');
    title.textContent = 'Could not load your links';
    const note = document.createElement('p');
    note.textContent = error.message;
    state.append(title, note);
    linksList.append(state);
    document.querySelector('#links-count').textContent = 'Unavailable';
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  formError.textContent = '';
  const submitButton = form.querySelector('button[type="submit"]');
  const originalLabel = submitButton.querySelector('span').textContent;
  submitButton.disabled = true;
  submitButton.querySelector('span').textContent = 'Making your link…';
  try {
    const result = await api('/api/shorten', {
      method: 'POST',
      body: JSON.stringify({
        originalUrl: longUrlInput.value,
        customCode: customCodeInput.value.trim()
      })
    });
    const checkedUrl = safeExternalUrl(result.shortUrl);
    if (!checkedUrl) throw new Error('The server returned an invalid short link.');
    resultLink.href = checkedUrl;
    resultLink.textContent = result.shortUrl;
    openResult.href = checkedUrl;
    resultOriginal.textContent = result.originalUrl;
    resultCard.hidden = false;
    customCodeInput.value = '';
    await refreshDashboard();
    resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    formError.textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector('span').textContent = originalLabel;
  }
});

document.querySelector('#copy-result').addEventListener('click', () => copyText(resultLink.href));
document.querySelector('#refresh-button').addEventListener('click', refreshDashboard);
document.querySelector('#search-input').addEventListener('input', renderLinks);
document.querySelector('#sort-select').addEventListener('change', renderLinks);

const themeButton = document.querySelector('.theme-toggle');
function setTheme(theme) {
  document.body.classList.toggle('dark', theme === 'dark');
  themeButton.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
}
let savedTheme = 'light';
try {
  savedTheme = localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  ownerId();
} catch {
  showToast('Browser storage is unavailable. Shrinkr needs it to remember this browser’s links.');
}
setTheme(savedTheme);
themeButton.addEventListener('click', () => {
  const nextTheme = document.body.classList.contains('dark') ? 'light' : 'dark';
  setTheme(nextTheme);
  try { localStorage.setItem(THEME_KEY, nextTheme); } catch { showToast('Theme changed for this session only.'); }
});

refreshDashboard();
