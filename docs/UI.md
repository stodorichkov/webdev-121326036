# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: `public/style.css` defines `--space-1…5` and `--text-sm…xl` in `:root`; `grep -nE "(margin|padding|gap|font-size):[^;]*[0-9](px|rem)" public/style.css` finds no spacing or font size typed outside them (the only raw sizes are `min-height: 44px`, the card `min-height: 7rem` and widths).
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. Signed in as Bob, the viewport set to 380, 768 and 1280 px: `scrollWidth` equals the viewport width each time (380/380, 768/768, 1280/1280) and no element's right edge passes it. Looked at the three screenshots for text running under other elements: none.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. A `PerformanceObserver` for `layout-shift` during a reload with every API call slowed by 800 ms: cumulative layout shift **0.042**, under the 0.1 that counts as good, but not zero. The cards reserve `min-height: 7rem`; the small shift is the list growing below the status line.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. `/api/events` held back: "Loading events…" is on screen (`state-loading.png`).
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. A new account that belongs to no club: "There are no upcoming events in your clubs yet. Check back later, or ask an organizer to publish one." (`state-empty.png`).
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. `/api/events` aborted as offline: "Cannot reach the server. Check your connection and try again." in the red alert line, no JSON (`state-error.png`).
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. "Sign up" on Blitz tournament: the card redraws with "You are registered" and one place fewer, without a reload (`state-success.png`).

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site, keyboard only: Tab ×6 to the e-mail field, type; Tab to the password, type, Enter → events; Tab to the first "Sign up", Enter → "You are registered"; Tab to "Sign out", Enter → back on the sign-in form. Every focused element had a solid outline (`keyboard-focus.png`).
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: `public/style.css`: `:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }`, and `grep -n "outline: *none\|outline: *0" public/style.css` finds nothing.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: computed with the WCAG 2 relative-luminance formula (a short Python script) for every text colour on `--bg` and `--surface`, in both themes. Lowest: light accent on bg 5.68:1; button text (surface on accent) 6.09:1 light, 7.68:1 dark; muted 6.95:1 light, 7.65:1 dark. Disabled buttons (opacity 0.6) are exempt. Not yet re-measured in a browser tool.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: `public/index.html`: each of the 10 inputs/selects/textareas has a `<label for>` with the matching `id`; no field relies on a placeholder (there are none).
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: `public/index.html:2` `<html lang="en">`, `:6` `<title>ClubSeats</title>`.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: `public/style.css`: `button`, `.button` (links styled as buttons), `input`, `select`, `textarea` all have `min-height: 44px`. Not yet measured on a phone.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site. As Alice, with the suggestion request held back: "Writing a suggestion. This can take a few seconds." and the button disabled (`model-thinking.png`).
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: locally (`npm start` against PostgreSQL 17 in Docker, demo seed) in headless Chromium 160 driven by Playwright, 2026-12-12; not yet on the live site, no `GEMINI_API_KEY`: "The model is not available right now, so this is a plain fallback text built from the form. Edit it as you like.", the description filled from the form, and both "Suggest a description" and "Publish event" enabled again (`model-fallback.png`).
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: `public/app.js:295-297` sets a status line that says whether the text came from the model or the fallback, and the text goes into the editable Description field, not into the event until the organizer publishes it.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: dark mode follows the system setting (`@media (prefers-color-scheme: dark)` in `public/style.css`), with its own colour set; contrast computed as above. No manual toggle: one less control, and the system setting is what the user already chose.

## Evidence

Screenshots from the local check (headless Chromium, 2026-12-12). The script that took them drove the app only through the page; the live site still has to be looked at once it is deployed.

| | |
|---|---|
| Loading ![Loading events](screenshots/state-loading.png) | Empty ![No upcoming events](screenshots/state-empty.png) |
| Error ![Cannot reach the server](screenshots/state-error.png) | Success ![You are registered](screenshots/state-success.png) |
| Model thinking ![Writing a suggestion](screenshots/model-thinking.png) | Model fallback ![Fallback text labelled](screenshots/model-fallback.png) |
| Keyboard focus ![Focus ring on Sign up](screenshots/keyboard-focus.png) | 380 px ![Phone width](screenshots/responsive-380.png) |
| 768 px ![Tablet width](screenshots/responsive-768.png) | 1280 px ![Desktop width](screenshots/responsive-1280.png) |
