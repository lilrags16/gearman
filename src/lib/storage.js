const DB_NAME = 'gearman-data';
const STORE_NAME = 'workspace';
const META_STORE = 'meta';
const STATE_KEY = 'main';
const LEGACY_OWNER_KEY = 'legacy-owner';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME);
      }
      if (!request.result.objectStoreNames.contains(META_STORE)) {
        request.result.createObjectStore(META_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function userStateKey(userId) {
  if (!userId) throw new TypeError('A user ID is required for the local workspace cache.');
  return `user:${userId}`;
}

export async function loadWorkspace(userId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    // Older installs had a single "main" record. Claim it and mark its owner
    // in one read/write transaction so two tabs cannot import it into different
    // accounts. App prefers a saved server workspace over this cache.
    const transaction = db.transaction([STORE_NAME, META_STORE], 'readwrite');
    const workspaceStore = transaction.objectStore(STORE_NAME);
    const metaStore = transaction.objectStore(META_STORE);
    let result = null;

    const userRequest = workspaceStore.get(userStateKey(userId));
    userRequest.onsuccess = () => {
      if (userRequest.result) {
        result = userRequest.result;
        return;
      }

      const ownerRequest = metaStore.get(LEGACY_OWNER_KEY);
      ownerRequest.onsuccess = () => {
        if (ownerRequest.result && ownerRequest.result !== userId) return;
        const legacyRequest = workspaceStore.get(STATE_KEY);
        legacyRequest.onsuccess = () => {
          if (!legacyRequest.result) return;
          result = legacyRequest.result;
          workspaceStore.put(result, userStateKey(userId));
          workspaceStore.delete(STATE_KEY);
          metaStore.put(userId, LEGACY_OWNER_KEY);
        };
      };
    };

    transaction.oncomplete = () => {
      db.close();
      resolve(result);
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
  });
}

export async function saveWorkspace(value, userId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(value, userStateKey(userId));
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
  });
}
