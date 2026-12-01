import type React from 'react';

/**
 * Focuses the next `[data-tally-field]` inside the nearest form (or provided root).
 */
export function focusNextTallyField(currentEl: HTMLElement | null) {
  if (!currentEl) return;
  const form = currentEl.closest('form');
  if (!form) return;

  const fields = Array.from(
    form.querySelectorAll<HTMLElement>('[data-tally-field]:not([disabled])'),
  );
  const idx = fields.indexOf(currentEl);
  if (idx >= 0 && idx + 1 < fields.length) {
    fields[idx + 1].focus();
  }
}

/**
 * Moves focus to the next `[data-tally-field]` inside the voucher form on Enter,
 * allowing Tally-style rapid keyboard data entry without touching the mouse.
 */
export function handleTallyEnter(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Enter') return;
  const target = e.target as HTMLElement;
  if (
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'BUTTON' ||
    target.getAttribute('data-tally-combobox') === 'true'
  ) {
    return;
  }

  const form = target.closest('form');
  if (!form) return;

  e.preventDefault();
  focusNextTallyField(target);
}
