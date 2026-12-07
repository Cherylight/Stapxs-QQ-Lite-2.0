import packageInfo from '../../../../../package.json' with { type: 'json' }

export const APP_BASE_VERSION: string = packageInfo.version

export function resolveRuntimeVersion(
    injectedVersion: unknown,
    fallbackVersion: string = APP_BASE_VERSION,
): string {
    if (typeof injectedVersion === 'string') {
        const trimmed = injectedVersion.trim()
        if (trimmed.length > 0) {
            return trimmed
        }
    }
    return fallbackVersion
}

export const APP_VERSION: string = resolveRuntimeVersion(
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : undefined,
    APP_BASE_VERSION,
)

export function formatDisplayVersion(version: string = APP_VERSION): string {
    const normalized = version.trim()
    if (!normalized) {
        return ''
    }
    return /^\d/.test(normalized) ? `v${normalized}` : normalized
}

export function normalizeTagVersion(tagName: string): string {
    const normalized = tagName.trim()
    if (/^v\d/i.test(normalized)) {
        return normalized.slice(1)
    }
    return normalized
}
