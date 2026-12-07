import type { Adjust, Crop, ExportOptions, Frame, FrameLook, VideoInfo } from './types';

/** 存到 IndexedDB 的工作现场：刷新或关掉浏览器后还能接着做 */
export interface Session {
  key: 'last';
  savedAt: number;
  fileName: string;
  fileSize: number;
  video: Blob | null;
  info: VideoInfo;
  frames: Frame[];
  manual: Record<number, boolean>;
  crops: Record<number, Crop>;
  adjust?: Record<number, Adjust>;
  texts?: Record<number, string>;
  looks?: Record<number, FrameLook>;
  copy: { title: string; intro: string; copyright: string; meanings: string[] };
  exportOptions: Omit<ExportOptions, 'platform'>;
  target: number;
  platform: 'wechat' | 'douyin';
  stage: 'settings' | 'work';
}

const DB_NAME = 'framekit';
const STORE = 'sessions';
const MAX_VIDEO_BYTES = 300 * 1024 * 1024;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

/**
 * 保存工作现场。video 传 undefined 表示沿用库里已有的视频，
 * 避免每次改选择都把几百兆的视频重新写一遍。
 */
export async function saveSession(session: Omit<Session, 'key' | 'video'> & { video?: Blob | null }): Promise<void> {
  const { video, ...rest } = session;
  const record: Session = { ...rest, key: 'last', video: video ?? null };
  if (video === undefined) {
    const prev = await tx<Session | undefined>('readonly', (s) => s.get('last'));
    record.video = prev?.video ?? null;
  } else if (record.video && record.video.size > MAX_VIDEO_BYTES) {
    record.video = null;
  }
  await tx('readwrite', (s) => s.put(record));
}

export async function loadSession(): Promise<Session | null> {
  try {
    const rec = await tx<Session | undefined>('readonly', (s) => s.get('last'));
    return rec ?? null;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete('last'));
  } catch {
    /* 清理失败不影响使用 */
  }
}
