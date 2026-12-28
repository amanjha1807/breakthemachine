// Change to your deployed API address (https) before publishing, and update
// host_permissions in manifest.json to match.
const API = 'http://localhost:8000';

const LABELS = {
  SUPPORTED: 'Evidence supports · प्रमाण समर्थन करता है',
  CONTRADICTED: 'Evidence conflicts · प्रमाण विरोध करता है',
  INSUFFICIENT_EVIDENCE: 'Could not verify · पुष्टि नहीं हो सकी',
  NOT_CHECKABLE: 'Not checkable · जाँच योग्य नहीं',
};

const $ = id => document.getElementById(id);

async function api(path, { method = 'GET', body } = {}) {
  const { token } = await chrome.storage.session.get('token');
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && token) {
    await chrome.storage.session.remove('token');
    await init();
    throw new Error('Your session expired. Please sign in again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

async function showCapture() {
  const { capture } = await chrome.storage.session.get('capture');
  $('preview').textContent = capture?.text ?? '';
  $('verify').disabled = !capture?.text;
  $('status').textContent = capture?.text
    ? 'Only this text is sent, and only when you click Verify.'
    : 'Select text on any page, right-click, and choose "Verify with BreakTheMachine".';
}

async function init() {
  // The token lives in session storage: it is cleared when the browser closes.
  const { token } = await chrome.storage.session.get('token');
  $('login-form').hidden = Boolean(token);
  $('main').hidden = !token;
  if (token) await showCapture();
}

function render(check) {
  if (check.status === 'failed') {
    $('status').textContent = check.error ?? 'The check failed. Try again.';
    return;
  }
  const s = check.summary ?? {};
  $('status').textContent = `${s.factual ?? 0} factual claims checked. ${s.contradicted ?? 0} conflict with evidence.`;
  for (const claim of check.claims ?? []) {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    label.className = `v-${claim.verdict}`;
    label.textContent = LABELS[claim.verdict] ?? claim.verdict;
    const text = document.createElement('div');
    text.textContent = claim.text;
    item.append(label, text);
    if (claim.correctFact) {
      const fact = document.createElement('p');
      fact.className = 'fact';
      fact.textContent = `Correct fact · सही तथ्य: ${claim.correctFact}`;
      item.append(fact);
    }
    if (claim.explanation) {
      const why = document.createElement('p');
      why.textContent = claim.explanation;
      item.append(why);
    }
    $('results').append(item);
  }
}

async function waitForResult(id) {
  for (let attempt = 0; attempt < 90; attempt++) {
    const check = await api(`/api/v1/checks/${id}`);
    if (check.status === 'completed' || check.status === 'failed') return render(check);
    $('status').textContent = `Checking... (${check.status})`;
    await new Promise(r => setTimeout(r, 2000));
  }
  $('status').textContent = 'Still running. You can see the result later on the dashboard.';
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const res = await fetch(`${API}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('email').value.trim(), password: $('password').value }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'Sign-in failed');
    await chrome.storage.session.set({ token: data.token });
    $('password').value = '';
    await init();
  } catch (err) {
    $('status').textContent = err.message;
    $('main').hidden = false; // make the status line visible
  }
});

$('verify').addEventListener('click', async () => {
  const { capture } = await chrome.storage.session.get('capture');
  $('verify').disabled = true;
  $('results').replaceChildren();
  $('status').textContent = 'Starting check...';
  try {
    const { id } = await api('/api/v1/checks', { method: 'POST', body: { text: capture.text, lang: $('lang').value } });
    await waitForResult(id);
  } catch (err) {
    $('status').textContent = err.message;
  } finally {
    $('verify').disabled = false;
  }
});

// A new selection updates the preview without reopening the panel.
chrome.storage.session.onChanged.addListener(changes => {
  if (changes.capture) showCapture();
});

init();
