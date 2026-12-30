import { stickerDisk } from './stickerCache.ts'

export interface EmojiFolderItem {
    name: string
    path: string
    url: string
    version?: string
}

const davNamespace = 'DAV:'
const davProperties = '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/><d:getlastmodified/><d:getcontentlength/></d:prop></d:propfind>'
const imageName = /^[^/\\]+\.(?:jpe?g|png|gif|webp|bmp|svg)$/i

export function parseWebEmojiFolder(input: string): URL | undefined {
    const address = input.trim()
    if (!/^https?:\/\/[^/\\\s]/i.test(address)) return

    try {
        const folder = new URL(address)
        if (folder.username || folder.password) return

        folder.hash = ''
        if (!folder.pathname.endsWith('/')) folder.pathname += '/'
        return folder
    } catch {
        return undefined
    }
}

export interface WebEmojiLogin {
    username: string
    password: string
}

export class WebEmojiAuthError extends Error {}

function requestOptions(login?: WebEmojiLogin): RequestInit {
    const headers = new Headers()
    if (login) {
        if (!login.username || login.username.includes(':')) throw new WebEmojiAuthError()
        const text = new TextEncoder().encode(login.username + ':' + login.password)
        headers.set('Authorization', 'Basic ' + btoa(String.fromCharCode(...text)))
    }
    // 不使用浏览器的 HTTP 认证缓存，也不把目录凭据转发到重定向地址。
    return { credentials: 'omit', referrerPolicy: 'no-referrer', headers, redirect: login ? 'error' : 'follow' }
}

function checkAuth(response?: Response) {
    if (response?.status === 401 || response?.status === 403) throw new WebEmojiAuthError()
}

export async function listWebEmojis(folder: URL, signal: AbortSignal, login?: WebEmojiLogin): Promise<EmojiFolderItem[]> {
    const request: RequestInit = { ...requestOptions(login), signal, cache: 'no-store' }
    const headers = new Headers(request.headers)
    headers.set('Depth', '1')
    headers.set('Content-Type', 'application/xml; charset=utf-8')
    const dav = await fetch(folder, {
        ...request,
        method: 'PROPFIND',
        headers,
        body: davProperties,
    }).catch(error => {
        // A plain HTTP index may allow a simple GET without allowing WebDAV's preflight.
        if (signal.aborted) throw error
        return undefined
    })

    if (dav?.status === 401) throw new WebEmojiAuthError()
    if (dav?.status === 207) {
        return collectImages(davLinks(await dav.text()), responseFolder(dav, folder))
    }

    const index = await fetch(folder, request)
    checkAuth(index)
    const contentType = index.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    if (!index.ok || (contentType !== 'text/html' && contentType !== 'application/xhtml+xml')) {
        throw new Error('The address does not provide a readable emoji directory')
    }

    // Keep the directory HTML inert while extracting its links.
    const template = document.createElement('template')
    template.innerHTML = await index.text()
    const links = Array.from(template.content.querySelectorAll('a[href]'), link => ({ href: link.getAttribute('href') ?? '' }))
    return collectImages(links, responseFolder(index, folder))
}

function responseFolder(response: Response, requested: URL): URL {
    const folder = parseWebEmojiFolder(response.url || requested.href)
    if (!folder || folder.origin !== requested.origin) {
        throw new Error('The emoji directory redirected to a different origin')
    }
    return folder
}

type DirectoryLink = { href: string, version?: string }

function davLinks(xml: string): DirectoryLink[] {
    const { documentElement: root } = new DOMParser().parseFromString(xml, 'application/xml')
    if (root.namespaceURI !== davNamespace || root.localName !== 'multistatus') {
        throw new Error('Invalid WebDAV directory response')
    }

    const links: DirectoryLink[] = []
    for (const entry of Array.from(root.getElementsByTagNameNS(davNamespace, 'response'))) {
        if (entry.getElementsByTagNameNS(davNamespace, 'collection').length) continue
        const statuses = Array.from(entry.getElementsByTagNameNS(davNamespace, 'status'))
        if (statuses.length && !statuses.some(status => /\s2\d{2}(?:\s|$)/.test(status.textContent ?? ''))) continue

        const href = entry.getElementsByTagNameNS(davNamespace, 'href')[0]?.textContent?.trim()
        if (!href) continue
        const value = (tag: string) => entry.getElementsByTagNameNS(davNamespace, tag)[0]?.textContent?.trim()
        links.push({ href, version: JSON.stringify([value('getetag'), value('getlastmodified'), value('getcontentlength')]) })
    }
    return links
}

function collectImages(links: DirectoryLink[], folder: URL): EmojiFolderItem[] {
    const images = new Map<string, EmojiFolderItem>()
    const folderPath = decodeURIComponent(folder.pathname)
    for (const { href, version } of links) {
        try {
            const image = new URL(href, folder)
            if (image.origin !== folder.origin || image.username || image.password) continue

            const imagePath = decodeURIComponent(image.pathname)
            if (!imagePath.startsWith(folderPath)) continue
            const name = imagePath.slice(folderPath.length)
            if (!imageName.test(name)) continue

            image.hash = ''
            images.set(image.href, { name, path: image.href, url: image.href, version })
        } catch {
            // Skip malformed links and filenames.
        }
    }
    return [...images.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

async function imageData(url: string, signal: AbortSignal, login?: WebEmojiLogin): Promise<Blob> {
    const response = await fetch(url, { ...requestOptions(login), signal, cache: 'no-cache' })
    checkAuth(response)
    if (!response.ok) throw new Error('Could not download the emoji image')

    const image = await response.blob()
    const contentType = image.type.split(';', 1)[0]
    if (!image.size || (contentType && contentType !== 'application/octet-stream' && !contentType.startsWith('image/'))) {
        throw new Error('The emoji URL did not return an image')
    }

    return image
}

const legacyPrefix = 'ssqq:web-sticker:v1:'

function legacyEntries(account: string) {
    const prefix = legacyPrefix + account + ':'
    const entries: [string, string][] = []
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (key?.startsWith(prefix)) entries.push([key, key.slice(prefix.length, key.lastIndexOf(':'))])
        }
    } catch { /* The old storage may be unavailable. */ }
    return entries
}

async function migrateFolder(account: string, names: Set<string>, active: () => boolean) {
    const scope = 'web:' + account
    await stickerDisk.prune(scope, names)
    for (const [key, name] of legacyEntries(account)) {
        if (!active()) return
        try {
            const raw = localStorage.getItem(key)
            if (!raw) continue
            if (names.has(name)) {
                const match = /^([^:]+):data:(image\/[\w.+-]+|application\/octet-stream);base64,(.+)$/i.exec(raw)
                if (!match) continue
                const bytes = Uint8Array.from(atob(match[3]), char => char.charCodeAt(0))
                const blob = new Blob([bytes], { type: match[2] })
                if (!await stickerDisk.save([scope, name], match[1], blob, true)) continue
            }
            if (localStorage.getItem(key) === raw) localStorage.removeItem(key)
        } catch { /* Ignore a damaged entry without interrupting other files. */ }
    }
}

export function clearWebEmojiCache(account: string) {
    return migrateFolder(account, new Set(), () => true)
}

async function versionFor(identity: string, sensitive: boolean) {
    if (!globalThis.crypto?.subtle) return sensitive ? undefined : encodeURIComponent(identity)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity))
    return btoa(String.fromCharCode(...new Uint8Array(digest)))
}

// Only URLs from the authenticated listing may access cached or remote files.
export function webEmojiSession(
    items: EmojiFolderItem[], login?: WebEmojiLogin, remembered = false,
    account?: string, folder?: string,
) {
    const allowed = new Map(items.map(item => [item.url, item]))
    const requests = new Set<AbortController>()
    let disposed = false
    const ready = account && folder && migrateFolder(account, new Set(items.map(item => encodeURIComponent(item.name))), () => !disposed)
    const pending = new Map<string, Promise<Blob>>()
    const loaded = new Map<string, { blob: Blob, src: string }>()

    async function load(item: EmojiFolderItem, signal: AbortSignal) {
        const { url } = item
        if (!ready || !folder) return imageData(url, signal, login)
        const identity = JSON.stringify([folder, login?.username, url, item.version])
        const version = await versionFor(identity, !!login || folder.includes('?') || url.includes('?'))
        await ready
        signal.throwIfAborted()
        if (!version) return imageData(url, signal, login)
        const key: [string, string] = ['web:' + account, encodeURIComponent(item.name)]
        const stored = await stickerDisk.read(key, version)
        signal.throwIfAborted()
        if (stored) return stored
        const blob = await imageData(url, signal, login)
        signal.throwIfAborted()
        await stickerDisk.save(key, version, blob)
        return blob
    }

    async function readBlob(url: string) {
        const item = allowed.get(url)
        if (!item || disposed) throw new Error('Invalid emoji entry')
        const cached = loaded.get(url)
        if (cached) return cached.blob
        const current = pending.get(url)
        if (current) return current
        const controller = new AbortController()
        requests.add(controller)
        const timer = setTimeout(() => controller.abort(), 15000)
        const task = load(item, controller.signal).then(blob => {
            controller.signal.throwIfAborted()
            loaded.set(url, { blob, src: URL.createObjectURL(blob) })
            return blob
        }).finally(() => {
            clearTimeout(timer)
            requests.delete(controller)
            pending.delete(url)
        })
        pending.set(url, task)
        return task
    }

    return {
        remembered,
        login: () => login,
        preview: (url: string) => loaded.get(url)?.src,
        async read(url: string) {
            await readBlob(url)
            if (disposed) throw new Error('Expired emoji session')
            return loaded.get(url)!.src
        },
        async base64(url: string) {
            const blob = await readBlob(url)
            return new Promise<string>((resolve, reject) => {
                const reader = new FileReader()
                reader.onload = () => {
                    if (disposed) reject(new Error('Expired emoji session'))
                    else resolve(String(reader.result).split(',', 2)[1])
                }
                reader.onerror = () => reject(reader.error)
                reader.readAsDataURL(blob)
            })
        },
        dispose() {
            disposed = true
            for (const request of requests) request.abort()
            for (const { src } of loaded.values()) URL.revokeObjectURL(src)
            loaded.clear()
        },
    }
}

export type WebEmojiSession = ReturnType<typeof webEmojiSession>
