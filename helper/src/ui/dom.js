/** Tiny DOM helpers — no framework, no dependencies. */

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;

    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key === 'value') node.value = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }

  append(node, children);
  return node;
}

export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/** Replaces the entire content of a container. */
export function mount(container, ...children) {
  clear(container);
  append(container, children);
  return container;
}

/**
 * Shows a transient toast.
 * @param {string} message
 * @param {'ok'|'error'} [tone]
 * @param {{label: string, onClick: () => void}} [action] optional inline button
 *   (toasts with an action linger longer so it can be used).
 */
export function toast(message, tone = 'ok', action = null) {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const node = el(
    'div',
    { class: `toast toast-${tone}` },
    el('span', { class: 'toast-msg', text: message }),
    action
      ? el('button', {
          class: 'toast-action',
          type: 'button',
          text: action.label,
          onClick: () => {
            node.remove();
            action.onClick?.();
          },
        })
      : null
  );
  region.append(node);
  const ttl = action ? 8000 : 2600;
  setTimeout(() => {
    node.classList.add('toast-out');
    setTimeout(() => node.remove(), 300);
  }, ttl);
}

/**
 * Deletes a session with an 8-second Undo in the toast instead of a
 * browser confirm dialog. `onChange` re-renders the current view.
 */
export function deleteWithUndo(store, session, onChange) {
  store.remove(session.id);
  onChange?.();
  toast(`Deleted “${session.title}”.`, 'ok', {
    label: 'Undo',
    onClick: () => {
      store.save(session);
      onChange?.();
      toast('Restored.');
    },
  });
}

/**
 * Copies text to the clipboard. Tries the async Clipboard API first, then
 * falls back to a hidden textarea + execCommand for older/locked-down
 * browsers. Resolves true on success.
 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function download(filename, text, type = 'text/markdown;charset=utf-8') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function confirmAction(message) {
  return globalThis.confirm?.(message) ?? false;
}

const dateFmt = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDate(ts) {
  try {
    return dateFmt.format(new Date(ts));
  } catch {
    return '';
  }
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
