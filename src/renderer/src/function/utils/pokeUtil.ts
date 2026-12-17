export interface PokeActionMap {
    name?: string
    private_name?: string
}

export interface PokeRequest {
    action: string
    params: {
        user_id: number
        group_id?: number
        target_id?: number
    }
}

export interface PokeNoticeChatTarget {
    type?: string
    id?: number | string
    name?: string
}

export interface PokeNoticeOptions {
    groupMembers?: Array<{
        user_id: number | string
        nickname?: string
        card?: string
    }>
    friends?: Array<{
        user_id?: number | string
        nickname?: string
        remark?: string
    }>
    selfLabel?: string
    fallbackAction?: string
    proxyUrl?: (src: string) => string
}

export interface ResolvedPokeNotice {
    str: string
    pokeMe: boolean
}

function toPositiveId(value: unknown): number | null {
    if (value == null || value === '') return null
    const num = Number(value)
    return Number.isFinite(num) && num > 0 ? num : null
}

function isSameId(a: unknown, b: unknown): boolean {
    if (a == null || a === '' || b == null || b === '') return false
    return String(a) === String(b)
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/**
 * 构建戳一戳 OneBot 请求（兼容 NapCat / LLOneBot / 通用 OneBot 实现）。
 *
 * 群聊发送 `group_id` + `user_id`；私聊不携带 `group_id`，
 * 以免 NapCat 等后端因存在 `group_id` 将 `friend_poke`/`send_poke` 错误路由到群聊。
 */
export function buildPokeRequest(
    pokeMap: PokeActionMap | undefined,
    chatType: string | undefined,
    chatId: number | string | undefined,
    userId?: number | string,
): PokeRequest | null {
    if (!pokeMap) return null

    const sessionId = toPositiveId(chatId)
    const targetId = toPositiveId(userId)

    if (chatType === 'group') {
        const action = pokeMap.name
        if (!action || sessionId === null || targetId === null) return null
        return {
            action,
            params: {
                user_id: targetId,
                group_id: sessionId,
            },
        }
    }

    if (chatType === 'user') {
        const action = pokeMap.private_name || pokeMap.name
        const peerId = sessionId ?? targetId
        if (!action || peerId === null) return null
        const params: PokeRequest['params'] = {
            user_id: peerId,
        }
        if (targetId !== null && targetId !== peerId) {
            params.target_id = targetId
        }
        return {
            action,
            params,
        }
    }

    return null
}

/**
 * 解析群聊或私聊戳一戳通知，判断是否属于当前打开的会话并构建展示文案。
 */
export function resolvePokeNotice(
    msg: Record<string, any>,
    currentChat: PokeNoticeChatTarget | undefined,
    selfId: number | string | undefined,
    options: PokeNoticeOptions = {},
): ResolvedPokeNotice | null {
    if (!msg || !currentChat) return null

    const effectiveSelfId = toPositiveId(selfId) ?? toPositiveId(msg.self_id)
    const target = pokeChat(msg, effectiveSelfId)
    const currentChatId = toPositiveId(currentChat.id)
    if (!target || target.type !== currentChat.type || target.id !== currentChatId) return null
    const groupId = target.type === 'group' ? target.id : null

    const actorId = toPositiveId(msg.sender_id) ?? toPositiveId(msg.user_id)
    const targetId = toPositiveId(msg.target_id) ?? toPositiveId(msg.user_id)
    const selfLabel = options.selfLabel ?? '你'
    const fallbackAction = options.fallbackAction ?? '戳了戳'
    const proxyUrl = options.proxyUrl ?? ((src: string) => src)

    const resolveUserEntry = (id: number | null): { txt: string; isMe: boolean } => {
        if (id !== null && isSameId(id, effectiveSelfId)) {
            return {
                txt: escapeHtml(selfLabel),
                isMe: true,
            }
        }
        let displayName = id !== null ? String(id) : ''
        if (groupId !== null) {
            const member = options.groupMembers?.find((item) =>
                isSameId(item.user_id, id),
            )
            if (member) {
                displayName = member.nickname || member.card || displayName
            }
        } else {
            if (isSameId(id, currentChatId) && currentChat.name) {
                displayName = currentChat.name
            } else {
                const friend = options.friends?.find((item) =>
                    isSameId(item.user_id, id),
                )
                if (friend) {
                    displayName = friend.remark || friend.nickname || displayName
                }
            }
        }
        return {
            txt: `<span>${escapeHtml(displayName)}</span>`,
            isMe: false,
        }
    }

    const userInfo = [resolveUserEntry(actorId), resolveUserEntry(targetId)]
    const rawInfo = Array.isArray(msg.raw_info) ? msg.raw_info : []
    const hasDescriptiveRawInfo = rawInfo.some(
        (item: any) =>
            (item?.type === 'nor' && item.txt != null && item.txt !== '') ||
            (item?.type === 'img' && item.src != null && item.src !== ''),
    )

    let str = ''
    if (hasDescriptiveRawInfo) {
        let getQQTimes = 0
        rawInfo.forEach((item: any) => {
            if (!item) return
            switch (item.type) {
                case 'img':
                    if (item.src) {
                        str += `<img src="${escapeHtml(proxyUrl(String(item.src)))}"/>`
                    }
                    break
                case 'nor':
                    if (item.txt != null) {
                        str += escapeHtml(String(item.txt))
                    }
                    break
                case 'qq': {
                    const entry = userInfo[getQQTimes]
                    if (entry) {
                        str += entry.txt
                    }
                    getQQTimes++
                    break
                }
            }
        })
    } else {
        const actionText = escapeHtml(String(msg.action || fallbackAction))
        const suffixText = msg.suffix ? escapeHtml(String(msg.suffix)) : ''
        str = `${userInfo[0].txt}${actionText}${userInfo[1].txt}${suffixText}`
    }

    return {
        str,
        pokeMe: userInfo[1].isMe,
    }
}

function pokeChat(msg: Record<string, any>, selfId: unknown) {
    const group = toPositiveId(msg.group_id)
    if (group !== null) return { type: 'group', id: group }
    const participants = [msg.user_id, msg.sender_id, msg.target_id]
        .map(toPositiveId)
        .filter((id): id is number => id !== null)
    const peer = participants.find(id => !isSameId(id, selfId)) ?? participants[0]
    return peer ? { type: 'user', id: peer } : null
}

export interface PagePoke {
    pokeKey: string
    sequence: number
    time: number
    raw: Record<string, any>
}

// The caller owns this map for one page only. Repeated pokes in the same
// second are distinct events, even when NapCat provides no message ID.
export function createPokeCache(chats = new Map<string, PagePoke[]>()) {
    let sequence = 0
    function key(selfId: unknown, chat: PokeNoticeChatTarget) {
        return String(selfId) + ':' + chat.type + ':' + chat.id
    }
    function remember(selfId: unknown, msg: Record<string, any>) {
        const account = toPositiveId(selfId) ?? toPositiveId(msg.self_id)
        if (!account || (toPositiveId(msg.self_id) && !isSameId(account, msg.self_id))) return
        const chat = pokeChat(msg, account)
        if (!chat) return
        const id = key(account, chat)
        const time = toPositiveId(msg.time) ?? Math.floor(Date.now() / 1000)
        sequence++
        const entry = { pokeKey: 'poke:' + sequence, sequence, time, raw: msg }
        const items = chats.get(id) ?? []
        chats.delete(id)
        chats.set(id, [...items.slice(-99), entry])
        const oldest = chats.keys().next().value
        if (chats.size > 100 && oldest) chats.delete(oldest)
        return entry.pokeKey
    }
    function get(selfId: unknown, chat: PokeNoticeChatTarget) {
        return chats.get(key(selfId, chat)) ?? []
    }
    return { remember, get, sequence: () => sequence }
}

// Preserve the original order of normal messages and the server's pagination
// boundaries. Older pokes become visible when their page is loaded.
export function withPagePokes(messages: any[], pokes: PagePoke[], selfId: number | string,
    chat: PokeNoticeChatTarget, options: PokeNoticeOptions,
    start: number, pageStart: number,
) {
    if (!pokes.length) return messages
    const hasStart = Number.isFinite(start) && start > 0
    const visible = pokes
        .filter(item => hasStart ? item.time >= start : item.sequence > pageStart)
        .sort((a, b) => a.time - b.time)
    const result: any[] = []
    let index = 0
    for (const item of visible) {
        const resolved = resolvePokeNotice(item.raw, chat, selfId, options)
        if (!resolved) continue
        while (index < messages.length && Number(messages[index].time) <= item.time) {
            result.push(messages[index++])
        }
        result.push({ post_type: 'notice', sub_type: 'poke', notice_type: 'notify',
            time: item.time, pokeKey: item.pokeKey, ...resolved })
    }
    return result.concat(messages.slice(index))
}
