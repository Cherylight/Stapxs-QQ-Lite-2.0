type RecordId = string | number
type HistoryItem = { message_id: RecordId; time: number }

// Read backwards from the latest message until we overlap the pre-suspend
// timeline. Some full-window adapters silently cap count, so try a cursor
// when increasing the window stops making progress.
export async function readRecoveryHistory<T extends HistoryItem>(
    anchor: HistoryItem | undefined,
    paging: string | undefined,
    fetchPage: (cursor: RecordId, count: number) => Promise<T[]>,
    active: () => boolean,
): Promise<T[]> {
    const seen = new Map<string, T>()
    let cursor: RecordId = 0
    let count = anchor ? 50 : 20
    let full = paging === 'full'
    for (let page = 0; page < 32 && active(); page++) {
        const items = await fetchPage(cursor, count)
        if (!active()) return []
        if (!items.length) break
        const previous = seen.size
        const boundary = anchor ? items.findIndex(item =>
            String(item.message_id) === String(anchor.message_id)) : -1
        for (const item of items.slice(boundary + 1)) {
            if (item.message_id == null || (anchor && item.time < anchor.time)) continue
            seen.set(String(item.message_id), item)
        }
        if (!anchor || boundary >= 0 || items[0].time < anchor.time || paging === 'none') break
        if (full && seen.size > previous && count < 400 && items.length >= count) {
            count *= 2
            continue
        }
        if (!full && seen.size === previous) break
        full = false
        const oldest = items[0]
        if (!oldest?.message_id || String(cursor) === String(oldest.message_id)) break
        cursor = oldest.message_id
        count = 100
    }
    return Array.from(seen.values())
}
