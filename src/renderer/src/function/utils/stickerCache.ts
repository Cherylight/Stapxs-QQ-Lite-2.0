import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb'

type Key = [scope: string, id: string]
type Meta = { size: number, used: number, version: string }
interface Stickers extends DBSchema {
    lists: { key: string, value: string[] }
    images: { key: Key, value: Blob }
    metadata: { key: Key, value: Meta, indexes: { used: number } }
    totals: { key: string, value: number }
}

const stores = ['metadata', 'images', 'totals'] as const
type Write = IDBPTransaction<Stickers, typeof stores, 'readwrite'>
const MiB = 1024 * 1024
let opening: Promise<IDBPDatabase<Stickers>> | undefined

function database() {
    if (opening) return opening
    const request = openDB<Stickers>('ssqq-stickers', 1, {
        upgrade(db) {
            db.createObjectStore('lists')
            db.createObjectStore('images')
            db.createObjectStore('metadata').createIndex('used', 'used')
            db.createObjectStore('totals')
        },
        blocking() {
            void request.then(db => db.close())
            opening = undefined
        },
        terminated() { opening = undefined },
    })
    // A blocked database must not hold the sticker panel or application reset open.
    opening = new Promise<IDBPDatabase<Stickers>>((resolve, reject) => {
        const timer = setTimeout(() => {
            void request.then(db => db.close(), () => {})
            reject(new Error('Sticker database unavailable'))
        }, 3000)
        request.then(resolve, reject).finally(() => clearTimeout(timer))
    }).catch(error => {
        opening = undefined
        throw error
    })
    return opening
}

// Keep binary data out of directory scans and LRU traversal.
async function remove(tx: Write, key: Key) {
    await tx.objectStore('images').delete(key)
    await tx.objectStore('metadata').delete(key)
}

async function write(operation: (tx: Write, bytes: number) => Promise<number>) {
    const db = await database()
    const tx = db.transaction(stores, 'readwrite')
    try {
        const totals = tx.objectStore('totals')
        const before = await totals.get('bytes') ?? 0
        const after = await operation(tx, before)
        if (after !== before) await totals.put(after, 'bytes')
        await tx.done
    } catch (error) {
        try { tx.abort() } catch { /* Already aborted. */ }
        await tx.done.catch(() => {})
        throw error
    }
}

async function evict(tx: Write, bytes: number, target: number) {
    if (bytes <= target) return bytes
    let cursor = await tx.objectStore('metadata').index('used').openCursor()
    while (cursor && bytes > target) {
        bytes -= cursor.value.size
        await remove(tx, cursor.primaryKey)
        cursor = await cursor.continue()
    }
    return bytes
}

export class StickerDisk {
    private readonly budget: number
    constructor(budget = 128 * MiB) {
        this.budget = budget
    }

    async read(key: Key, version: string) {
        try {
            const db = await database()
            const tx = db.transaction(['metadata', 'images'], 'readwrite')
            const meta = tx.objectStore('metadata')
            const task = (async () => {
                const record = await meta.get(key)
                if (record?.version !== version) return undefined
                const blob = await tx.objectStore('images').get(key)
                if (!blob || blob.size !== record.size) return undefined
                await meta.put({ ...record, used: Date.now() }, key)
                return blob
            })()
            return (await Promise.all([task, tx.done]))[0]
        } catch { return undefined }
    }

    async save(key: Key, version: string, blob: Blob, migrate = false) {
        if (!blob.size || blob.size > Math.min(this.budget, 16 * MiB)) return false
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                await write(async (tx, bytes) => {
                    const meta = tx.objectStore('metadata')
                    const old = await meta.get(key)
                    if (old && (migrate || old.version === version)) return bytes
                    if (old) {
                        await remove(tx, key)
                        bytes -= old.size
                    }
                    bytes = await evict(tx, bytes, this.budget - blob.size)
                    await tx.objectStore('images').put(blob, key)
                    await meta.put({ version, size: blob.size, used: Date.now() }, key)
                    return bytes + blob.size
                })
                return true
            } catch (error) {
                if (attempt || (error as Error).name !== 'QuotaExceededError') return false
                // Commit reclaimed space separately so a failed retry cannot roll it back.
                await write((tx, bytes) => evict(tx, bytes, bytes - blob.size)).catch(() => {})
            }
        }
        return false
    }

    async prune(scope: string, keep: Set<string>) {
        await write(async (tx, bytes) => {
            const range = IDBKeyRange.bound([scope], [scope, []])
            let cursor = await tx.objectStore('metadata').openCursor(range)
            while (cursor) {
                if (!keep.has(cursor.key[1])) {
                    bytes -= cursor.value.size
                    await remove(tx, cursor.key)
                }
                cursor = await cursor.continue()
            }
            return bytes
        }).catch(() => {})
    }
}

export const stickerDisk = new StickerDisk()

export async function saveRoaming(scope: string, urls: string[]) {
    try {
        const db = await database()
        await db.put('lists', urls, scope)
        await stickerDisk.prune(scope, new Set(urls))
        return true
    } catch { return false }
}

export async function readRoaming(scope: string): Promise<string[] | undefined> {
    let saved: string[] | undefined
    try { saved = await (await database()).get('lists', scope) } catch { /* Memory only. */ }
    const key = 'ssqq:stickers:v1:' + scope
    try {
        const raw = localStorage.getItem(key)
        if (raw) {
            const urls = JSON.parse(raw)
            if (!saved && Array.isArray(urls) && urls.every(url => typeof url === 'string' && /^https?:\/\//i.test(url))) {
                saved = urls
                if (!await saveRoaming(scope, urls)) return saved
            }
            localStorage.removeItem(key)
        }
    } catch { /* Legacy storage may be disabled. */ }
    return saved
}

export async function resetStickerCache() {
    try {
        const db = await database()
        const tx = db.transaction([...stores, 'lists'], 'readwrite')
        const operations = [...stores, 'lists' as const].map(name => tx.objectStore(name).clear())
        await Promise.all([...operations, tx.done])
    } catch { /* A failed cache reset must not block resetting application settings. */ }
}
