import * as ExpoCrypto from "expo-crypto";

/**
 * Polyfill `globalThis.crypto.getRandomValues` & `randomUUID` untuk runtime Hermes React Native.
 * Dibutuhkan oleh `generateUuidV7()` (`@kopdes/shared/format`) dan `randomSaltHex()` (`offlineAuth`).
 */
export function ensureCryptoPolyfill(): void {
  const g = globalThis as unknown as {
    crypto?: {
      getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
      randomUUID?: () => string;
    };
  };

  if (!g.crypto) {
    g.crypto = {};
  }

  if (typeof g.crypto.getRandomValues !== "function") {
    g.crypto.getRandomValues = <T extends ArrayBufferView>(array: T): T => {
      if (array instanceof Uint8Array) {
        return ExpoCrypto.getRandomValues(array) as unknown as T;
      }
      const view = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      ExpoCrypto.getRandomValues(view);
      return array;
    };
  }

  if (typeof g.crypto.randomUUID !== "function" && typeof ExpoCrypto.randomUUID === "function") {
    g.crypto.randomUUID = () => ExpoCrypto.randomUUID();
  }
}

ensureCryptoPolyfill();
