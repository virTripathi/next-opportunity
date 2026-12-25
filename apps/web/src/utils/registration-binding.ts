export const CONNECT_EXTENSION_INTENT_KEY = 'no_connect_extension_intent';
const bindingKey = 'runglane-verification';
const lifetime = 30 * 60 * 1000;

function pendingRegistration() {
  const stored = localStorage.getItem(bindingKey);
  if (!stored) return;
  const [expires, binding, intent] = stored.split(':');
  if (Number(expires) > Date.now() && binding) return { binding, intent };
  localStorage.removeItem(bindingKey);
}

export function getBinding() {
  return pendingRegistration()?.binding;
}

// Move the tab's request into the expiring browser binding, never into the email URL.
export function saveRegistration(binding: string) {
  const pending = pendingRegistration();
  const connect =
    sessionStorage.getItem(CONNECT_EXTENSION_INTENT_KEY) === '1' ||
    (pending?.binding === binding && pending.intent === 'extension');
  localStorage.setItem(
    bindingKey,
    [Date.now() + lifetime, binding, connect ? 'extension' : ''].join(':'),
  );
  sessionStorage.removeItem(CONNECT_EXTENSION_INTENT_KEY);
}

export function completeRegistration(binding?: string) {
  const pending = pendingRegistration();
  if (!pending || pending.binding !== binding) return;
  localStorage.removeItem(bindingKey);
  if (pending.intent === 'extension') {
    sessionStorage.setItem(CONNECT_EXTENSION_INTENT_KEY, '1');
  }
}
