// Carries code from the chat of the AI guide to the Code security audit page.
let waiting = null;

export function giveCode(code) {
  waiting = code;
  window.dispatchEvent(new Event('btm:code')); // for when that page is already open
}
export function takeCode() {
  const code = waiting;
  waiting = null;
  return code;
}
