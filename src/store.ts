// Local projects: every open picture is kept in this browser (IndexedDB) so closing the tab loses nothing.
import type { Doc } from './doc'
import { writeMeePic } from './formats'
export interface Saved { id: string; name: string; updated: number; thumb: string; blob: Blob; w: number; h: number }
const open = () => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('meepic', 1); r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const db = await open(); return new Promise<T>((res, rej) => { const r = f(db.transaction('projects', mode).objectStore('projects')); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) }) }
export async function saveLocal(d: Doc) {
  const k = Math.min(1, 220 / Math.max(d.w, d.h)), t = d.render(k), thumb = t.toDataURL('image/jpeg', 0.7), blob = await writeMeePic(d)
  await tx('readwrite', (s) => s.put({ id: d.id, name: d.name, updated: Date.now(), thumb, blob, w: d.w, h: d.h } satisfies Saved)); d.dirty = false
}
export const listLocal = async (): Promise<Saved[]> => ((await tx('readonly', (s) => s.getAll())) as Saved[]).sort((a, b) => b.updated - a.updated)
export const getLocal = (id: string) => tx<Saved | undefined>('readonly', (s) => s.get(id))
export const delLocal = (id: string) => tx('readwrite', (s) => s.delete(id))
