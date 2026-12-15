import { Option } from "effect";

const getItem = Option.liftThrowable((storage: Storage, key: string) =>
  storage.getItem(key),
);
const setItem = Option.liftThrowable(
  (storage: Storage, key: string, value: string) => storage.setItem(key, value),
);
const removeItem = Option.liftThrowable((storage: Storage, key: string) =>
  storage.removeItem(key),
);

// Accessing `localStorage` / `sessionStorage` itself can throw in restricted browser contexts.
const defaultStorage = Option.liftThrowable(() => localStorage);
const defaultSessionStorage = Option.liftThrowable(() => sessionStorage);

function resolveStorage(storage?: Storage): Option.Option<Storage> {
  return storage ? Option.some(storage) : defaultStorage();
}

export function readStorage(
  key: string,
  storage?: Storage,
): Option.Option<string> {
  return resolveStorage(storage).pipe(
    Option.flatMap((store) => getItem(store, key)),
    Option.flatMap(Option.fromNullishOr),
  );
}

export function writeStorage(
  key: string,
  value: string,
  storage?: Storage,
): boolean {
  return Option.isSome(
    Option.flatMap(resolveStorage(storage), (store) =>
      setItem(store, key, value),
    ),
  );
}

export function removeStorage(key: string, storage?: Storage): boolean {
  return Option.isSome(
    Option.flatMap(resolveStorage(storage), (store) => removeItem(store, key)),
  );
}

export function readSessionStorage(key: string): Option.Option<string> {
  return defaultSessionStorage().pipe(
    Option.flatMap((store) => getItem(store, key)),
    Option.flatMap(Option.fromNullishOr),
  );
}

export function removeSessionStorage(key: string): boolean {
  return Option.isSome(
    Option.flatMap(defaultSessionStorage(), (store) => removeItem(store, key)),
  );
}

export function writeSessionStorage(key: string, value: string): boolean {
  return Option.isSome(
    Option.flatMap(defaultSessionStorage(), (store) =>
      setItem(store, key, value),
    ),
  );
}
