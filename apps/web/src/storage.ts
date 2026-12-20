import type { KeyValueStore } from "./types.js";

export const SESSION_KEY = "casino.auth.session";
export const FINGERPRINT_KEY = "casino.auth.fingerprint";
export const PENDING_OTP_KEY = "casino.auth.pendingOtp";

export function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = { ...initial };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = value;
    },
    removeItem(key) {
      delete data[key];
    }
  };
}

export function browserStore(): KeyValueStore {
  return {
    getItem(key) {
      try {
        return globalThis.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      globalThis.localStorage.setItem(key, value);
    },
    removeItem(key) {
      globalThis.localStorage.removeItem(key);
    }
  };
}

export function randomFingerprint(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `web-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
