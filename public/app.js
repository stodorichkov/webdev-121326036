// Browser side: sign-in/sign-up, the upcoming events list, and (slice 2) signing up, cancelling and who is coming.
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

const el = (tag, className, text) => Object.assign(document.createElement(tag), className ? { className } : {}, text ? { textContent: text } : {});

/** sign up or cancel; the card is redrawn with the answer, and the message stays on it */
async function changeRegistration(e, li, button) {
  const signUp = !e.registered;
  button.disabled = true;
  button.textContent = signUp ? 'Signing up…' : 'Cancelling…';
  try {
    const { message, event } = await api(`/api/events/${e.id}/registration`, { method: signUp ? 'POST' : 'DELETE' });
    const next = renderEvent({ ...e, ...event });
    li.replaceWith(next);
    setNote(next, message, false);
    next.querySelector('button')?.focus();
  } catch (err) {
    if (err.status === 401) return signedOut();
    button.disabled = false;
    button.textContent = signUp ? 'Sign up' : 'Cancel registration';
    setNote(li, err.message, true);
  }
}

function setNote(li, text, isError) {
  const note = li.querySelector('.note');
  note.textContent = text;
  note.className = `note ${isError ? 'error' : 'success'}`;
}

/** organizer panel: loading, empty, error, list */
async function toggleWhoIsComing(e, li, button) {
  const panel = li.querySelector('.who-panel');
  if (!panel.hidden) {
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    return;
  }
  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  panel.replaceChildren(el('p', 'status', 'Loading registrations…'));
  try {
    const { registrations } = await api(`/api/events/${e.id}/registrations`);
    if (registrations.length === 0) {
      panel.replaceChildren(el('p', 'status', 'Nobody has signed up yet. Members see this event in their list and can sign up there.'));
      return;
    }
    const list = el('ol', 'who-list');
    list.append(...registrations.map((r) => el('li', '', `${r.name} · ${r.email}`)));
    panel.replaceChildren(el('p', 'status', `${registrations.length} of ${e.capacity} places taken`), list);
  } catch (err) {
    if (err.status === 401) return signedOut();
    panel.replaceChildren(el('p', 'error', err.message));
  }
}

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
  const actions = el('div', 'actions');
  if (e.registered || e.freePlaces > 0) {
    const button = el('button', e.registered ? 'secondary' : '', e.registered ? 'Cancel registration' : 'Sign up');
    button.type = 'button';
    button.setAttribute('aria-label', `${button.textContent}: ${e.title}`);
    button.addEventListener('click', () => changeRegistration(e, li, button));
    actions.append(button);
  }
  const panel = el('div', 'who-panel');
  panel.hidden = true;
  panel.id = `who-${e.id}`;
  if (e.role === 'organizer') {
    const who = el('button', 'secondary', 'Who is coming');
    who.type = 'button';
    who.setAttribute('aria-expanded', 'false');
    who.setAttribute('aria-controls', panel.id);
    who.addEventListener('click', () => toggleWhoIsComing(e, li, who));
    actions.append(who);
  }
  const note = el('p', 'note');
  note.setAttribute('role', 'status');
  li.append(actions, note, panel);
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
