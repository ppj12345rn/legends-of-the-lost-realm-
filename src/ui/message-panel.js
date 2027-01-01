const SECONDS = 4;

/** Shows what is written on a sign, or a short note. Touches pass through it to the game. */
export function createMessagePanel() {
  const panel = document.getElementById('message');
  const title = document.getElementById('message-title');
  const text = document.getElementById('message-text');
  let timer = 0;

  /** `message` is { title, text, stays } or null to close. */
  return function show(message) {
    clearTimeout(timer);
    panel.hidden = !message;
    if (!message) return;
    title.textContent = message.title ?? '';
    title.hidden = !message.title;
    text.textContent = message.text;
    if (!message.stays) timer = setTimeout(() => show(null), SECONDS * 1000);
  };
}
