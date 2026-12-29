import type { PanoramaProject } from '../types/studio';

const DB_NAME = 'sesame-street-view-studio';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_ASSETS = 'assets';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Could not open local studio storage.'));
    };
  });
  return dbPromise;
}

export async function listProjects(): Promise<PanoramaProject[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).getAll();
    req.onsuccess = () => {
      const items = (req.result as PanoramaProject[]) || [];
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error || new Error('Could not load saved projects.'));
  });
}

export async function getProject(id: string): Promise<PanoramaProject | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const req = tx.objectStore(STORE_PROJECTS).get(id);
    req.onsuccess = () => resolve((req.result as PanoramaProject) ?? null);
    req.onerror = () => reject(req.error || new Error('Could not load project.'));
  });
}

export async function saveProject(project: PanoramaProject): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(project);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save project locally.'));
  });
}

export async function saveAssetBlob(key: string, blob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ASSETS, 'readwrite');
    tx.objectStore(STORE_ASSETS).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save image file locally.'));
  });
}

export async function getAssetBlob(key: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ASSETS, 'readonly');
    const req = tx.objectStore(STORE_ASSETS).get(key);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error || new Error('Could not read saved image file.'));
  });
}

export async function deleteAssetBlob(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ASSETS, 'readwrite');
    tx.objectStore(STORE_ASSETS).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not delete image file.'));
  });
}

export function collectProjectAssetKeys(project: PanoramaProject): string[] {
  const keys = new Set<string>();
  const addMeta = (m?: { blobKey: string; thumbBlobKey?: string }) => {
    if (!m) return;
    if (m.blobKey) keys.add(m.blobKey);
    if (m.thumbBlobKey) keys.add(m.thumbBlobKey);
  };
  addMeta(project.originalPanorama);
  addMeta(project.finalPanorama);
  for (const s of project.slices) {
    addMeta(s.original);
    addMeta(s.enhanced);
  }
  return Array.from(keys);
}

export async function deleteProjectWithAssets(project: PanoramaProject): Promise<void> {
  const db = await openDb();
  const keys = collectProjectAssetKeys(project);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_ASSETS], 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(project.id);
    const assetStore = tx.objectStore(STORE_ASSETS);
    for (const k of keys) {
      assetStore.delete(k);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not delete project.'));
  });
}

export async function estimateStorageUsageBytes(): Promise<{ used: number; quota: number } | null> {
  if (!navigator.storage || !navigator.storage.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return {
      used: est.usage || 0,
      quota: est.quota || 0,
    };
  } catch {
    return null;
  }
}

export function createAssetKey(projectId: string, label: string): string {
  return `${projectId}:${label}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
}

export function createProjectId(): string {
  return `env_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
