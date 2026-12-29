type RecentEmojiMode = 'none' | 'order' | '100times' | '500times'

const frequencyWindows = { '100times': 100, '500times': 500 }

export function recordEmoji<T>(history: T[], id: T, mode: RecentEmojiMode, orderLimit = 30) {
    if (mode === 'none') return history
    if (mode === 'order') return [...new Set([id, ...history])].slice(0, orderLimit)
    return [id, ...history.slice(0, frequencyWindows[mode] - 1)]
}

export function rankEmojis<T>(history: readonly T[], mode: RecentEmojiMode): T[] {
    if (mode === 'none') return []
    if (mode === 'order') return [...new Set(history)]

    // 历史按时间倒序保存，频率相同时保留最近使用的在前。
    const counts = new Map<T, number>()
    for (const id of history.slice(0, frequencyWindows[mode])) {
        counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}

export function orderResponses(available: readonly number[], ranked: readonly number[]) {
    const remaining = new Set(available)
    const used = ranked.filter(id => remaining.delete(id))
    return [...used, ...remaining]
}
