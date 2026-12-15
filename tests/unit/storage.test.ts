import { expect, test } from "bun:test";
import { Option } from "effect";
import {
  readStorage,
  removeStorage,
  writeStorage,
} from "../../src/client/storage";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key) {
      return map.get(key) ?? null;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key) {
      map.delete(key);
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test("storage helpers round-trip values and treat missing keys as None", () => {
  const store = memoryStorage();
  expect(readStorage("missing", store)).toEqual(Option.none());
  expect(writeStorage("tidefront.seat.a", "secret", store)).toBe(true);
  expect(readStorage("tidefront.seat.a", store)).toEqual(Option.some("secret"));
  expect(removeStorage("tidefront.seat.a", store)).toBe(true);
  expect(readStorage("tidefront.seat.a", store)).toEqual(Option.none());
});

test("storage helpers swallow browser storage errors cleanly", () => {
  const broken: Storage = {
    length: 0,
    clear() {
      throw new Error("denied");
    },
    getItem() {
      throw new Error("denied");
    },
    key() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("quota");
    },
  };
  expect(readStorage("k", broken)).toEqual(Option.none());
  expect(writeStorage("k", "v", broken)).toBe(false);
  expect(removeStorage("k", broken)).toBe(false);
});
