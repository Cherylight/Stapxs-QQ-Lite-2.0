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

export async function listWebEmojis(folder: URL, signal: AbortSignal): Promise<EmojiFolderItem[]> {
    const request: RequestInit = { signal, referrerPolicy: 'no-referrer', cache: 'no-store' }
    const dav = await fetch(folder, {
        ...request,
        method: 'PROPFIND',
        headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body: davProperties,
    }).catch(error => {
        // A plain HTTP index may allow a simple GET without allowing WebDAV's preflight.
        if (signal.aborted) throw error
        return undefined
    })

    if (dav?.status === 207) {
        return collectImages(davLinks(await dav.text()), responseFolder(dav, folder))
    }

    const index = await fetch(folder, request)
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

export async function readWebEmoji(url: string, signal: AbortSignal): Promise<string> {
    const response = await fetch(url, { signal, referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error('Could not download the emoji image')

    const image = await response.blob()
    const contentType = image.type.split(';', 1)[0]
    if (!image.size || (contentType && contentType !== 'application/octet-stream' && !contentType.startsWith('image/'))) {
        throw new Error('The emoji URL did not return an image')
    }

    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
            const dataUrl = String(reader.result)
            resolve(dataUrl.slice(dataUrl.indexOf(',') + 1))
        }
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(image)
    })
}
