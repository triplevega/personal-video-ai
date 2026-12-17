import type { Draft } from './lora-project';
import type { DesignDraft } from './design-project';
import type { PhotoCharacterDraft } from './photo-character-model';

type SavedDraft = { draft: Draft; step: number };

function connect() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pva-lora-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function read<T>(key: string) {
  const db = await connect();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const request = db.transaction('projects').objectStore('projects').get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function save<T>(key: string, value: T) {
  const db = await connect();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('projects', 'readwrite');
      transaction.objectStore('projects').put(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export const readDraft = () => read<SavedDraft>('current');
export const saveDraft = (value: SavedDraft) => save('current', value);
export const readDesign = () => read<DesignDraft>('from-drawing');
export const saveDesign = (value: DesignDraft) => save('from-drawing', value);

export const readPhotoCharacter = () => read<PhotoCharacterDraft>('from-photos');
export const savePhotoCharacter = (value: PhotoCharacterDraft) => save('from-photos', value);
