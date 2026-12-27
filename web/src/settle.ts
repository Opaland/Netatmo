// #981: a field that is typed (a date, digit by digit) acts once it is left. Left by a press, it waits
// for the press to end: a redraw between the two takes away what the finger is on, and the click is
// lost. One rule for the fields of the settings (main.ts) and for the date of « Ma journée ».
let pressed = false; // a pointer is down: what it is on must still be there when it goes up

export function watchPress() {
  window.addEventListener('pointerdown', () => (pressed = true), true);
  for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => (pressed = false), true);
}

/** afterPress, and once a list opened by that press is left: drawn before, it would close under the finger. */
export function onceSettled(act: () => void) {
  afterPress((byPress) => {
    const now = document.activeElement;
    if (byPress && now instanceof HTMLSelectElement) now.addEventListener('blur', () => onceSettled(act), { once: true });
    else act();
  });
}

/** Runs `act` now, or once the press under way has ended and its click has been handled. */
export function afterPress(act: (byPress: boolean) => void) {
  if (!pressed) return void setTimeout(() => act(false));
  // a press that turns into a drag or a scroll ends by a `pointercancel`, without a click
  const done = new AbortController();
  for (const end of ['pointerup', 'pointercancel']) {
    window.addEventListener(end, () => (done.abort(), setTimeout(() => act(true))), { signal: done.signal });
  }
}
