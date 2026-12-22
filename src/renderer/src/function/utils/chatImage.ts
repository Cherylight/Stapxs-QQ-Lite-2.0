const MiB = 1024 * 1024
const target = 3 * MiB

export function imageLimits(device: { deviceMemory?: number, hardwareConcurrency?: number }) {
    const limited = (device.deviceMemory ?? Infinity) <= 4 ||
        (device.hardwareConcurrency ?? Infinity) <= 4
    if (limited) return { threshold: target, pixels: 3000000, edge: 2560 }
    return { threshold: 4 * MiB, pixels: 6000000, edge: 4096 }
}

// Canvas 只保留第一帧。APNG 的 acTL 必须出现在 IDAT 前。
async function isStatic(file: Blob) {
    if (file.type === 'image/jpeg') return true
    if (!['image/png', 'image/webp'].includes(file.type)) return false
    const header = new DataView(await file.slice(0, 65536).arrayBuffer())
    if (header.byteLength < 21) return false
    if (file.type === 'image/webp') {
        return header.getUint32(12) !== 0x56503858 || !(header.getUint8(20) & 2)
    }
    for (let i = 8; i + 8 <= header.byteLength; i += 12 + header.getUint32(i)) {
        const tag = header.getUint32(i + 4)
        if (tag === 0x6163544c) return false
        if (tag === 0x49444154) return true
    }
    return false
}

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
    if (typeof createImageBitmap === 'function') {
        try {
            return await createImageBitmap(file)
        } catch {
            // 部分 WebView 只支持通过 img 解码。
        }
    }
    const url = URL.createObjectURL(file)
    try {
        return await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image()
            image.onload = () => resolve(image)
            image.onerror = () => reject(new Error('Image decode failed'))
            image.src = url
        })
    } finally {
        URL.revokeObjectURL(url)
    }
}

function hasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number) {
    // 分块读取，避免再分配一整张 RGBA 位图。
    for (let y = 0; y < height; y += 128) {
        const { data } = ctx.getImageData(0, y, width, Math.min(128, height - y))
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] !== 255) return true
        }
    }
    return false
}

async function compress(file: Blob, limits: ReturnType<typeof imageLimits>) {
    const canvas = document.createElement('canvas')
    const source = await decode(file)
    try {
        const { width, height } = source
        let scale = Math.min(1, limits.edge / Math.max(width, height),
            Math.sqrt(limits.pixels / (width * height)))
        let type = 'image/jpeg'
        for (const quality of [0.92, 0.84, 0.78]) {
            canvas.width = Math.max(1, Math.floor(width * scale))
            canvas.height = Math.max(1, Math.floor(height * scale))
            const ctx = canvas.getContext('2d', { willReadFrequently: file.type !== 'image/jpeg' })
            if (!ctx) throw new Error('Canvas unavailable')
            ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
            if (quality === 0.92 && file.type !== 'image/jpeg' &&
                hasAlpha(ctx, canvas.width, canvas.height)) {
                type = 'image/webp' // 不支持 WebP 编码的浏览器自动返回 PNG
            }
            const result = await new Promise<Blob>((resolve, reject) => {
                canvas.toBlob(blob => {
                    if (blob?.size) resolve(blob)
                    else reject(new Error('Image encode failed'))
                }, type, quality)
            })
            if (result.size <= target) return result
            scale *= Math.min(0.85, 0.9 * Math.sqrt(target / result.size))
        }
        throw new Error('Image exceeds size limit')
    } finally {
        canvas.width = canvas.height = 0
        if ('close' in source) source.close()
        else source.removeAttribute('src')
    }
}

async function prepareChatImage(file: Blob, onCompress: () => void) {
    const limits = imageLimits(navigator)
    if (file.size <= limits.threshold) return file
    if (!await isStatic(file)) {
        if (file.size <= 4 * MiB) return file
        throw new Error('Unsupported or animated image exceeds size limit')
    }
    onCompress()
    return compress(file, limits)
}

// 粘贴多图时串行解码，前一张失败不影响后续任务。
let pending = Promise.resolve()

export function readChatImage(file: Blob, onCompress: () => void) {
    const job = pending.then(async () => {
        const image = await prepareChatImage(file, onCompress)
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as string)
            reader.onerror = () => reject(reader.error)
            reader.onabort = () => reject(new Error('Image read aborted'))
            reader.readAsDataURL(image)
        })
    })
    pending = job.then(() => {}, () => {})
    return job
}
