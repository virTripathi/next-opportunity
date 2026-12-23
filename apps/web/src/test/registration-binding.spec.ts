import { afterEach, expect, it, vi } from 'vitest';
import {
  CONNECT_EXTENSION_INTENT_KEY,
  completeRegistration,
  getBinding,
  saveRegistration,
} from '../utils/registration-binding';

afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
});

it('keeps the request through a resend and consumes it once', () => {
  vi.useFakeTimers();
  sessionStorage.setItem(CONNECT_EXTENSION_INTENT_KEY, '1');
  saveRegistration('original');
  vi.advanceTimersByTime(20 * 60_000);
  saveRegistration('original');
  vi.advanceTimersByTime(20 * 60_000);
  expect(getBinding()).toBe('original');
  completeRegistration('original');
  expect(sessionStorage.getItem(CONNECT_EXTENSION_INTENT_KEY)).toBe('1');
  sessionStorage.clear();
  completeRegistration('original');
  expect(sessionStorage.getItem(CONNECT_EXTENSION_INTENT_KEY)).toBeNull();
});

it('never connects an expired signup', () => {
  vi.useFakeTimers();
  sessionStorage.setItem(CONNECT_EXTENSION_INTENT_KEY, '1');
  saveRegistration('original');
  vi.advanceTimersByTime(30 * 60_000);
  completeRegistration('original');
  expect(sessionStorage.getItem(CONNECT_EXTENSION_INTENT_KEY)).toBeNull();
  expect(getBinding()).toBeUndefined();
});

it('does not transfer an extension request to a separate web signup', () => {
  sessionStorage.setItem(CONNECT_EXTENSION_INTENT_KEY, '1');
  saveRegistration('original');
  saveRegistration('unrelated');
  completeRegistration('original');
  expect(getBinding()).toBe('unrelated');
  completeRegistration('unrelated');
  expect(sessionStorage.getItem(CONNECT_EXTENSION_INTENT_KEY)).toBeNull();
});
