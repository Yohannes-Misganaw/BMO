const KEY = "taps.flash";

export function setFlash(message: string): void {
  window.sessionStorage.setItem(KEY, message);
}

export function takeFlash(): string | null {
  const message = window.sessionStorage.getItem(KEY);
  window.sessionStorage.removeItem(KEY);
  return message;
}
