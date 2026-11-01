// Browser side: two screens for slice 1, sign-in/sign-up and the upcoming events list.
const $ = (id) => document.getElementById(id);
let mode = 'signin';

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      ...options,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
    });
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Check your connection and try again.'), { status: 0 });
  }
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.error ?? 'Something went wrong. Try again.'), { status: res.status });
  return body;
}

function show(view) {
  $('booting').hidden = true;
  $('auth-view').hidden = view !== 'auth';
  $('events-view').hidden = view !== 'events';
}

function setMode(next) {
  mode = next;
  const signup = mode === 'signup';
  $('auth-title').textContent = signup ? 'Create an account' : 'Sign in';
  $('auth-submit').textContent = signup ? 'Sign up' : 'Sign in';
  $('auth-toggle').textContent = signup ? 'Already have an account? Sign in' : 'No account yet? Sign up';
  $('name-field').hidden = !signup;
  $('password').autocomplete = signup ? 'new-password' : 'current-password';
  $('auth-error').hidden = true;
}

function signedOut() {
  $('who').hidden = true;
  setMode('signin');
  show('auth');
  $('email').focus();
}

function signedIn(user) {
  $('who-name').textContent = user.name;
  $('who').hidden = false;
  show('events');
  loadEvents();
}

const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' });

function renderEvent(e) {
  const li = document.createElement('li');
  li.className = 'card';
  const h = document.createElement('h3');
  h.textContent = e.title;
  const club = document.createElement('p');
  club.textContent = e.clubName;
  const time = document.createElement('p');
  time.textContent = `${when(e.startsAt)} · ${e.place}`;
  const places = document.createElement('p');
  if (e.freePlaces > 0) places.textContent = `${e.freePlaces} of ${e.capacity} places free`;
  else {
    places.textContent = 'This event is full';
    places.className = 'full';
  }
  li.append(h, club, time, places);
  if (e.registered) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = 'You are registered';
    li.append(badge);
  }
  return li;
}

async function loadEvents() {
  const list = $('events');
  list.replaceChildren();
  $('events-error').hidden = true;
  $('events-status').textContent = 'Loading events…';
  try {
    const { events } = await api('/api/events');
    if (events.length === 0) {
      $('events-status').textContent = 'There are no upcoming events in your clubs yet. Check back later, or ask an organizer to publish one.';
      return;
    }
    $('events-status').textContent = `${events.length} upcoming event${events.length === 1 ? '' : 's'}`;
    list.append(...events.map(renderEvent));
  } catch (err) {
    if (err.status === 401) return signedOut();
    $('events-status').textContent = '';
    $('events-error').textContent = err.message;
    $('events-error').hidden = false;
  }
}

$('auth-toggle').addEventListener('click', () => setMode(mode === 'signin' ? 'signup' : 'signin'));

$('auth-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const button = $('auth-submit');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = mode === 'signup' ? 'Creating account…' : 'Signing in…';
  $('auth-error').hidden = true;
  const body = { email: $('email').value, password: $('password').value };
  if (mode === 'signup') body.name = $('name').value;
  try {
    const { user } = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify(body) });
    $('password').value = '';
    signedIn(user);
  } catch (err) {
    $('auth-error').textContent = err.message;
    $('auth-error').hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});

$('signout').addEventListener('click', async () => {
  try {
    await api('/api/auth/signout', { method: 'POST' });
  } finally {
    signedOut();
  }
});

api('/api/me').then(({ user }) => signedIn(user), signedOut);
