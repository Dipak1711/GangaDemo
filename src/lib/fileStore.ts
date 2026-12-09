/**
 * Attached files live in IndexedDB (localStorage is far too small for them).
 * Records only keep the file's id, name, type and size; the bytes are looked
 * up here by id when someone previews or downloads the file.
 */

const DB_NAME = 'ganga_erp_files'
const STORE = 'files'

export const MAX_FILE_BYTES = 5 * 1024 * 1024

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser cannot store files.'))
    // Never leave the caller waiting forever (e.g. another tab is mid-upgrade): fail with a clear message instead.
    const timer = window.setTimeout(() => reject(new Error('File storage is busy. Close other Ganga ERP tabs and try again.')), 8000)
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => {
      window.clearTimeout(timer)
      const db = request.result
      // Let other tabs upgrade or clear storage; the next call simply reopens.
      db.onversionchange = () => { db.close(); opening = null }
      db.onclose = () => { opening = null }
      resolve(db)
    }
    request.onerror = () => { window.clearTimeout(timer); reject(request.error ?? new Error('Could not open file storage.')) }
  })
  opening.catch(() => { opening = null })
  return opening
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const request = work(tx.objectStore(STORE))
        tx.oncomplete = () => resolve(request.result)
        tx.onerror = () => reject(tx.error ?? new Error('File storage failed.'))
        tx.onabort = () => reject(tx.error ?? new Error('File storage was aborted (the browser may be out of space).'))
      }),
  )
}

export const saveFile = (id: string, file: Blob) => run('readwrite', (s) => s.put(file, id)).then(() => undefined)
/** Files of saved documents are fetched from Supabase ("sb:" + storage path); files just chosen are still in the browser. */
export async function loadFile(id: string): Promise<Blob | undefined> {
  if (id.startsWith('sb:')) {
    const { fileUrl } = await import('@/erp/db')
    const response = await fetch(await fileUrl(id.slice(3)))
    if (!response.ok) throw new Error('Could not open the file.')
    return response.blob()
  }
  return run<Blob | undefined>('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>)
}
export const deleteFile = (id: string) => run('readwrite', (s) => s.delete(id)).then(() => undefined)

/** Remove stored files that no record points at any more (cancelled forms, purged records, data resets). */
export async function pruneFiles(keep: Set<string>): Promise<void> {
  const keys = (await run('readonly', (s) => s.getAllKeys())) as IDBValidKey[]
  await Promise.all(keys.map(String).filter((k) => !keep.has(k)).map((k) => deleteFile(k)))
}

export function formatBytes(bytes?: number): string {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export type PreviewKind = 'image' | 'pdf' | 'text' | 'none'
export function previewKind(mime = '', name = ''): PreviewKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return 'image'
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (mime.startsWith('text/') || ['txt', 'csv'].includes(ext)) return 'text'
  return 'none'
}
