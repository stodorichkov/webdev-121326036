// Browser side: sign-in (password or Google), the upcoming events list with sign-up and cancel,
// clubs to join, and for organizers the event form with a model suggestion and who is coming.
const $ = (id) => document.getElementById(id);
let mode = 'signin';
let editingId = null;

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
  loadClubs();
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
    const edit = el('button', 'secondary', 'Edit');
    edit.type = 'button';
    edit.setAttribute('aria-label', `Edit: ${e.title}`);
    edit.addEventListener('click', () => startEditing(e));
    actions.append(edit);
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

// ---- clubs (AC-14) ----

async function loadClubs() {
  const list = $('clubs');
  list.replaceChildren();
  $('clubs-error').hidden = true;
  $('clubs-status').textContent = 'Loading clubs…';
  try {
    const { clubs } = await api('/api/clubs');
    $('clubs-status').textContent = clubs.length ? '' : 'There are no clubs yet.';
    list.append(...clubs.map(renderClub));
    const organized = clubs.filter((c) => c.role === 'organizer');
    $('ev-club').replaceChildren(...organized.map((c) => Object.assign(document.createElement('option'), { value: c.id, textContent: c.name })));
    $('form-view').hidden = organized.length === 0;
  } catch (err) {
    if (err.status === 401) return signedOut();
    $('clubs-status').textContent = '';
    $('clubs-error').textContent = err.message;
    $('clubs-error').hidden = false;
  }
}

function renderClub(c) {
  const li = el('li');
  const roles = { organizer: 'You organize this club', member: 'You are a member' };
  li.append(el('span', '', `${c.name}${c.role ? ` · ${roles[c.role]}` : ''}`));
  if (!c.role) {
    const join = el('button', '', 'Join');
    join.type = 'button';
    join.setAttribute('aria-label', `Join ${c.name}`);
    join.addEventListener('click', async () => {
      join.disabled = true;
      join.textContent = 'Joining…';
      try {
        const { message } = await api(`/api/clubs/${c.id}/membership`, { method: 'POST' });
        $('clubs-status').textContent = message;
        await Promise.all([loadClubs(), loadEvents()]);
        $('clubs-status').textContent = message;
      } catch (err) {
        if (err.status === 401) return signedOut();
        join.disabled = false;
        join.textContent = 'Join';
        $('clubs-error').textContent = err.message;
        $('clubs-error').hidden = false;
      }
    });
    li.append(join);
  }
  return li;
}

// ---- the event form for organizers (AC-8, AC-9, AC-10) ----

const pad = (n) => String(n).padStart(2, '0');
/** an ISO time as the value of a datetime-local input, in the browser's time zone */
function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formFields() {
  const local = $('ev-start').value;
  return {
    clubId: Number($('ev-club').value),
    title: $('ev-title').value,
    startsAt: local ? new Date(local).toISOString() : '',
    place: $('ev-place').value,
    capacity: Number($('ev-capacity').value),
    description: $('ev-description').value,
    notes: $('ev-notes').value,
  };
}

function resetForm() {
  editingId = null;
  $('event-form').reset();
  $('ev-club').disabled = false;
  $('form-title').textContent = 'New event';
  $('ev-save').textContent = 'Publish event';
  $('ev-cancel').hidden = true;
  $('ev-error').hidden = true;
  $('ev-suggest-status').textContent = '';
  $('ev-suggest-error').hidden = true;
}

function startEditing(e) {
  resetForm();
  editingId = e.id;
  $('ev-club').value = String(e.clubId);
  $('ev-club').disabled = true;
  $('ev-title').value = e.title;
  $('ev-start').value = toLocalInput(e.startsAt);
  $('ev-place').value = e.place;
  $('ev-capacity').value = e.capacity;
  $('ev-description').value = e.description;
  $('form-title').textContent = `Edit: ${e.title}`;
  $('ev-save').textContent = 'Save changes';
  $('ev-cancel').hidden = false;
  $('ev-success').textContent = '';
  $('ev-title').focus();
}

$('ev-cancel').addEventListener('click', resetForm);

$('ev-suggest').addEventListener('click', async () => {
  const button = $('ev-suggest');
  button.disabled = true;
  button.textContent = 'Asking the model…';
  $('ev-suggest-status').textContent = 'Writing a suggestion. This can take a few seconds.';
  $('ev-suggest-error').hidden = true;
  try {
    const { description, source } = await api('/api/events/suggestion', { method: 'POST', body: JSON.stringify(formFields()) });
    $('ev-description').value = description;
    $('ev-suggest-status').textContent = source === 'model'
      ? 'Suggestion from the model: check it and edit it before you save. Date and place come from the form, not from the model.'
      : 'The model is not available right now, so this is a plain fallback text built from the form. Edit it as you like.';
  } catch (err) {
    if (err.status === 401) return signedOut();
    // right under the button, not by "Publish event" where it was out of sight
    $('ev-suggest-status').textContent = '';
    $('ev-suggest-error').textContent = err.message;
    $('ev-suggest-error').hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = 'Suggest a description';
  }
});

$('event-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const button = $('ev-save');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Saving…';
  $('ev-error').hidden = true;
  $('ev-success').textContent = '';
  try {
    const { notes, ...fields } = formFields();
    const { message } = editingId
      ? await api(`/api/events/${editingId}`, { method: 'PUT', body: JSON.stringify(fields) })
      : await api('/api/events', { method: 'POST', body: JSON.stringify(fields) });
    resetForm();
    $('ev-success').textContent = message;
    loadEvents();
  } catch (err) {
    if (err.status === 401) return signedOut();
    $('ev-error').textContent = err.message;
    $('ev-error').hidden = false;
    button.textContent = label;
  } finally {
    button.disabled = false;
    if (button.textContent === 'Saving…') button.textContent = editingId ? 'Save changes' : 'Publish event';
  }
});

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

// the Google button stays hidden unless the server has Sign in with Google set up
api('/api/auth/options').then(({ google }) => {
  $('google-signin').hidden = !google;
}, () => {});

// a failed Google sign-in comes back as /?auth_error=<message>
const authError = new URLSearchParams(location.search).get('auth_error');
if (authError) history.replaceState(null, '', '/');

api('/api/me').then(({ user }) => signedIn(user), () => {
  signedOut();
  if (authError) {
    $('auth-error').textContent = authError;
    $('auth-error').hidden = false;
  }
});
