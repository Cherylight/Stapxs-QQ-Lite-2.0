export interface EmojiFolderItem {
    name: string
    path: string
    url: string
}

const davNamespace = 'DAV:'
const davProperties = '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>'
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
    const links = Array.from(template.content.querySelectorAll('a[href]'), link => link.getAttribute('href') ?? '')
    return collectImages(links, responseFolder(index, folder))
}

function responseFolder(response: Response, requested: URL): URL {
    const folder = parseWebEmojiFolder(response.url || requested.href)
    if (!folder || folder.origin !== requested.origin) {
        throw new Error('The emoji directory redirected to a different origin')
    }
    return folder
}

function davLinks(xml: string): string[] {
    const { documentElement: root } = new DOMParser().parseFromString(xml, 'application/xml')
    if (root.namespaceURI !== davNamespace || root.localName !== 'multistatus') {
        throw new Error('Invalid WebDAV directory response')
    }

    const links: string[] = []
    for (const entry of root.getElementsByTagNameNS(davNamespace, 'response')) {
        if (entry.getElementsByTagNameNS(davNamespace, 'collection').length) continue
        const statuses = Array.from(entry.getElementsByTagNameNS(davNamespace, 'status'))
        if (statuses.length && !statuses.some(status => /\s2\d{2}(?:\s|$)/.test(status.textContent ?? ''))) continue

        const href = entry.getElementsByTagNameNS(davNamespace, 'href')[0]?.textContent?.trim()
        if (href) links.push(href)
    }
    return links
}

function collectImages(links: string[], folder: URL): EmojiFolderItem[] {
    const images = new Map<string, EmojiFolderItem>()
    const folderPath = decodeURIComponent(folder.pathname)
    for (const link of links) {
        try {
            const image = new URL(link, folder)
            if (image.origin !== folder.origin || image.username || image.password) continue

            const imagePath = decodeURIComponent(image.pathname)
            if (!imagePath.startsWith(folderPath)) continue
            const name = imagePath.slice(folderPath.length)
            if (!imageName.test(name)) continue

            image.hash = ''
            images.set(image.href, { name, path: image.href, url: image.href })
        } catch {
            // Skip malformed links and filenames.
        }
    }
    return [...images.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

async function imageData(url: string, signal: AbortSignal, login?: WebEmojiLogin): Promise<string> {
    const response = await fetch(url, { ...requestOptions(login), signal })
    checkAuth(response)
    if (!response.ok) throw new Error('Could not download the emoji image')

    const image = await response.blob()
    const contentType = image.type.split(';', 1)[0]
    if (!image.size || (contentType && contentType !== 'application/octet-stream' && !contentType.startsWith('image/'))) {
        throw new Error('The emoji URL did not return an image')
    }

    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(image)
    })
}

// 仅为该目录返回的文件授权。缩略图、预览与发送共用同一份图片数据。
export function webEmojiSession(items: EmojiFolderItem[], login?: WebEmojiLogin, remembered = false) {
    const allowed = new Set(items.map(item => item.url))
    const requests = new Set<AbortController>()
    let disposed = false
    const pending = new Map<string, Promise<string>>()
    const loaded = new Map<string, string>()
    return {
        remembered,
        login: () => login,
        preview: (url: string) => loaded.get(url),
        async read(url: string) {
            if (!allowed.has(url) || disposed) throw new Error('Invalid emoji entry')
            const cached = loaded.get(url)
            if (cached) return cached
            const current = pending.get(url)
            if (current) return current
            const controller = new AbortController()
            requests.add(controller)
            const timer = setTimeout(() => controller.abort(), 15000)
            const task = imageData(url, controller.signal, login).then(data => {
                controller.signal.throwIfAborted()
                loaded.set(url, data)
                return data
            }).finally(() => {
                clearTimeout(timer)
                requests.delete(controller)
                pending.delete(url)
            })
            pending.set(url, task)
            return task
        },
        dispose() {
            disposed = true
            for (const request of requests) request.abort()
            loaded.clear()
        },
    }
}

export type WebEmojiSession = ReturnType<typeof webEmojiSession>
