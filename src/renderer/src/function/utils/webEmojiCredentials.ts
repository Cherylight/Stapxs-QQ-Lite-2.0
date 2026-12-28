import { openDB } from 'idb'
import type { WebEmojiLogin } from './webEmojiFolder'

const encoder = new TextEncoder()
const storageKey = (account: string) => 'ssqq:web-emoji-login:' + account

export function forgetWebEmojiLogin(account: string) {
    localStorage.removeItem(storageKey(account))
}

// 凭据单独存放，不进入设置导出。不可导出的密钥保留在本机 IndexedDB。
async function browserKey(create: boolean): Promise<CryptoKey> {
    const db = await openDB('ssqq-web-emoji', 1, {
        upgrade(db) { db.createObjectStore('keys') },
    })
    try {
        const existing = await db.get('keys', 'dav')
        if (existing) return existing
        if (!create) throw new Error('No saved key')
        const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
        await db.add('keys', key, 'dav')
        return key
    } finally {
        db.close()
    }
}

export async function saveWebEmojiLogin(account: string, folder: string, login: WebEmojiLogin) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const additionalData = encoder.encode(JSON.stringify([account, folder]))
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData },
        await browserKey(true), encoder.encode(JSON.stringify(login)))
    const value = btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)))
    localStorage.setItem(storageKey(account), value)
}

export async function savedWebEmojiLogin(account: string, folder: string): Promise<WebEmojiLogin | undefined> {
    try {
        const value = localStorage.getItem(storageKey(account))
        if (!value) return
        const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0))
        const additionalData = encoder.encode(JSON.stringify([account, folder]))
        const result = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData },
            await browserKey(false), bytes.slice(12))
        return JSON.parse(new TextDecoder().decode(result))
    } catch {
        // 账号、目录或本机密钥不匹配时不自动提交凭据。
        return undefined
    }
}
