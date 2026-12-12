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
- [ ] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: not checked yet: needs DevTools device mode in a browser. Code only: `main` has `max-width: 48rem`, `.bar`, `.actions` and the club rows wrap (`flex-wrap: wrap`), fields have `max-width: 24rem`.
- [ ] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: not checked yet: needs the Performance panel (layout shift). Code only: cards reserve `min-height: 7rem`; there are no images.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [ ] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: not checked in a browser yet. Code: `public/app.js:166` "Loading events…", `:189` "Loading clubs…", `:94` "Loading registrations…", each in a `role="status"` paragraph.
- [ ] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: not checked in a browser yet. Code: `public/app.js:170` "There are no upcoming events in your clubs yet. Check back later, or ask an organizer to publish one."
- [ ] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: not checked in a browser yet. Code: `public/app.js:16-19` shows the server's `error` sentence or "Cannot reach the server. Check your connection and try again.", in `role="alert"` paragraphs; the server never sends a stack trace (`test/http.test.js` "an unexpected error is a generic 500").
- [ ] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: not checked in a browser yet. Code: `public/app.js:129` redraws the card with "You are registered" and the new free places.

## Keyboard and accessibility

- [ ] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: not checked yet: needs a browser (Tab through sign in → Sign up on an event → Sign out). Code only: every control is a native `<button>`, `<a>` or form field, no `tabindex` and no click handlers on non-interactive elements.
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

- [ ] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: not checked in a browser yet. Code: `public/app.js:288-290` disables the button and shows "Writing a suggestion. This can take a few seconds."
- [ ] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: not checked in a browser yet. Code: `public/app.js:297` "The model is not available right now, so this is a plain fallback text…"; the form stays usable.
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: `public/app.js:295-297` sets a status line that says whether the text came from the model or the fallback, and the text goes into the editable Description field, not into the event until the organizer publishes it.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: dark mode follows the system setting (`@media (prefers-color-scheme: dark)` in `public/style.css`), with its own colour set; contrast computed as above. No manual toggle: one less control, and the system setting is what the user already chose.

## Evidence

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->
