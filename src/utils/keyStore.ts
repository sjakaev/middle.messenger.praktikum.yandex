// The opened private key stays in the browser between visits (IndexedDB keeps
// a CryptoKey as it is, and the key cannot be exported from there). Where
// IndexedDB does not work it lives only until the page is closed.

export interface StoredKeys {
    userId: number;
    privateKey: CryptoKey;
    publicKey: string;
}

const DB_NAME = 'kurlik-keys';
const STORE = 'keys';
const RECORD = 'me';

let memory: StoredKeys | null = null;

const openDb = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest) {
    const db = await openDb();
    try {
        return await new Promise<T>((resolve, reject) => {
            const request = action(db.transaction(STORE, mode).objectStore(STORE));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } finally {
        db.close();
    }
}

export async function saveKeys(keys: StoredKeys) {
    memory = keys;
    await run('readwrite', (store) => store.put(keys, RECORD)).catch(() => null);
}

// The keys of this user, if this browser has them.
export async function loadKeys(userId: number) {
    if (memory?.userId === userId) {
        return memory;
    }
    const stored = await run<StoredKeys | undefined>('readonly', (store) => store.get(RECORD))
        .catch(() => undefined);
    memory = stored?.userId === userId ? stored : null;
    return memory;
}

export async function clearKeys() {
    memory = null;
    await run('readwrite', (store) => store.delete(RECORD)).catch(() => null);
}
