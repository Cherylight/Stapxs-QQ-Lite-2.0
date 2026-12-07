import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
    buildPokeRequest,
    resolvePokeNotice,
} from '../src/renderer/src/function/utils/pokeUtil.ts'

test('buildPokeRequest omits group_id in private chat and preserves it in group chat', () => {
    const napcatPokeMap = {
        name: 'group_poke',
        private_name: 'friend_poke',
    }

    // Group chat: uses group_poke with user_id + group_id
    const groupReq = buildPokeRequest(napcatPokeMap, 'group', 123456, 987654)
    assert.deepEqual(groupReq, {
        action: 'group_poke',
        params: {
            user_id: 987654,
            group_id: 123456,
        },
    })

    // Private chat (poking the friend via toolbar or friend avatar): uses friend_poke WITHOUT group_id
    const privateFriendReq = buildPokeRequest(napcatPokeMap, 'user', 20002, 20002)
    assert.deepEqual(privateFriendReq, {
        action: 'friend_poke',
        params: {
            user_id: 20002,
        },
    })
    assert.equal('group_id' in privateFriendReq.params, false)
    assert.equal('target_id' in privateFriendReq.params, false)

    // Private chat (poking self avatar inside a friend's chat): passes peer as user_id and self as target_id, still NO group_id
    const privateSelfReq = buildPokeRequest(napcatPokeMap, 'user', 20002, 10001)
    assert.deepEqual(privateSelfReq, {
        action: 'friend_poke',
        params: {
            user_id: 20002,
            target_id: 10001,
        },
    })
    assert.equal('group_id' in privateSelfReq.params, false)

    // Private chat with undefined userId falls back to chatId
    const privateFallbackReq = buildPokeRequest(napcatPokeMap, 'user', 20002, undefined)
    assert.deepEqual(privateFallbackReq, {
        action: 'friend_poke',
        params: {
            user_id: 20002,
        },
    })
})

test('buildPokeRequest supports unified send_poke config and guards invalid inputs', () => {
    const unifiedPokeMap = { name: 'send_poke' }

    assert.deepEqual(buildPokeRequest(unifiedPokeMap, 'group', 555001, 666002), {
        action: 'send_poke',
        params: {
            user_id: 666002,
            group_id: 555001,
        },
    })

    const privateUnified = buildPokeRequest(unifiedPokeMap, 'user', 666002, 666002)
    assert.deepEqual(privateUnified, {
        action: 'send_poke',
        params: {
            user_id: 666002,
        },
    })
    assert.equal('group_id' in privateUnified.params, false)

    // Invalid / unsupported inputs return null
    assert.equal(buildPokeRequest(undefined, 'user', 20002, 20002), null)
    assert.equal(buildPokeRequest(unifiedPokeMap, '', 20002, 20002), null)
    assert.equal(buildPokeRequest(unifiedPokeMap, 'group', 555001, undefined), null)
    assert.equal(buildPokeRequest(unifiedPokeMap, 'user', -10000, -10000), null)
    assert.equal(buildPokeRequest(unifiedPokeMap, 'user', 0, 0), null)
})

test('resolvePokeNotice handles private poke notices across NapCat/OneBot formats', () => {
    const openPrivateChat = { type: 'user', id: 20002, name: 'Alice' }

    // 1. I poke friend with full raw_info
    const selfPokesFriend = resolvePokeNotice(
        {
            post_type: 'notice',
            notice_type: 'notify',
            sub_type: 'poke',
            user_id: 10001,
            target_id: 20002,
            raw_info: [
                { type: 'qq', uid: 'u_me' },
                { type: 'nor', txt: '戳了戳' },
                { type: 'qq', uid: 'u_alice' },
                { type: 'nor', txt: '的肩膀' },
            ],
        },
        openPrivateChat,
        10001,
    )
    assert.deepEqual(selfPokesFriend, {
        str: '你戳了戳<span>Alice</span>的肩膀',
        pokeMe: false,
    })

    // 2. Friend pokes me
    const friendPokesSelf = resolvePokeNotice(
        {
            post_type: 'notice',
            notice_type: 'notify',
            sub_type: 'poke',
            user_id: 20002,
            target_id: 10001,
            raw_info: [
                { type: 'qq', uid: 'u_alice' },
                { type: 'img', src: 'https://example.com/poke.png' },
                { type: 'nor', txt: '戳了戳' },
                { type: 'qq', uid: 'u_me' },
            ],
        },
        openPrivateChat,
        10001,
        { proxyUrl: (src) => `proxy:${src}` },
    )
    assert.deepEqual(friendPokesSelf, {
        str: '<span>Alice</span><img src="proxy:https://example.com/poke.png"/>戳了戳你',
        pokeMe: true,
    })

    // 3. NapCat format where user_id is peer and sender_id is actual actor (self poking friend)
    const napcatPeerUserId = resolvePokeNotice(
        {
            post_type: 'notice',
            notice_type: 'notify',
            sub_type: 'poke',
            user_id: 20002,
            sender_id: 10001,
            target_id: 20002,
            raw_info: [
                { type: 'qq', uid: 'u_me' },
                { type: 'qq', uid: 'u_alice' },
            ],
        },
        openPrivateChat,
        10001,
    )
    assert.deepEqual(napcatPeerUserId, {
        str: '你戳了戳<span>Alice</span>',
        pokeMe: false,
    })

    // 4. Poking self in friend's private chat (peer in user_id, actor/target both self)
    const selfPokeInFriendChat = resolvePokeNotice(
        {
            post_type: 'notice',
            notice_type: 'notify',
            sub_type: 'poke',
            user_id: 20002,
            sender_id: 10001,
            target_id: 10001,
            raw_info: [
                { type: 'qq', uid: 'u_me' },
                { type: 'nor', txt: '戳了戳自己' },
            ],
        },
        openPrivateChat,
        10001,
    )
    assert.deepEqual(selfPokeInFriendChat, {
        str: '你戳了戳自己',
        pokeMe: true,
    })

    // 5. Fallback when raw_info is omitted (e.g. generic OneBot 11 extension with action/suffix)
    const noRawInfo = resolvePokeNotice(
        {
            post_type: 'notice',
            notice_type: 'notify',
            sub_type: 'poke',
            user_id: 20002,
            target_id: 10001,
            action: '拍了拍',
            suffix: '的小脑袋',
        },
        openPrivateChat,
        10001,
    )
    assert.deepEqual(noRawInfo, {
        str: '<span>Alice</span>拍了拍你的小脑袋',
        pokeMe: true,
    })

    // 6. Another friend's private poke must NOT leak into current private chat
    const otherFriendPoke = resolvePokeNotice(
        {
            post_type: 'notice',
            notice_type: 'notify',
            sub_type: 'poke',
            user_id: 30003,
            target_id: 10001,
        },
        openPrivateChat,
        10001,
    )
    assert.equal(otherFriendPoke, null)

    // 7. Self-chat matches only when self chat is open
    const selfChatMsg = {
        post_type: 'notice',
        notice_type: 'notify',
        sub_type: 'poke',
        user_id: 10001,
        target_id: 10001,
    }
    assert.equal(resolvePokeNotice(selfChatMsg, openPrivateChat, 10001), null)
    assert.deepEqual(
        resolvePokeNotice(selfChatMsg, { type: 'user', id: 10001, name: 'Me' }, 10001),
        { str: '你戳了戳你', pokeMe: true },
    )
})

test('resolvePokeNotice preserves group poke behavior and prevents cross-type collision', () => {
    const groupMsg = {
        post_type: 'notice',
        notice_type: 'notify',
        sub_type: 'poke',
        group_id: 20002,
        user_id: 30003,
        target_id: 10001,
        raw_info: [
            { type: 'qq', uid: 'u_bob' },
            { type: 'nor', txt: '戳了戳' },
            { type: 'qq', uid: 'u_me' },
        ],
    }

    // Must not match a private chat that happens to share the same numeric ID
    assert.equal(
        resolvePokeNotice(groupMsg, { type: 'user', id: 20002, name: 'Alice' }, 10001),
        null,
    )

    // Matches group chat with HTML-escaped nickname
    const resolved = resolvePokeNotice(
        groupMsg,
        { type: 'group', id: 20002, name: 'Test Group' },
        10001,
        {
            groupMembers: [{ user_id: 30003, nickname: 'Bob<script>' }],
        },
    )
    assert.deepEqual(resolved, {
        str: '<span>Bob&lt;script&gt;</span>戳了戳你',
        pokeMe: true,
    })

    // Missing member falls back to user_id instead of throwing
    const missingMember = resolvePokeNotice(
        groupMsg,
        { type: 'group', id: 20002, name: 'Test Group' },
        10001,
        { groupMembers: [] },
    )
    assert.deepEqual(missingMember, {
        str: '<span>30003</span>戳了戳你',
        pokeMe: true,
    })
})

test('Chat.vue and msg.ts wire buildPokeRequest and resolvePokeNotice', () => {
    const chatSource = readFileSync(
        new URL('../src/renderer/src/pages/Chat.vue', import.meta.url),
        'utf8',
    )
    const sendPokeMatch = chatSource.match(/function sendPoke\([\s\S]*?\n\}/)
    assert.ok(sendPokeMatch, 'sendPoke function should exist in Chat.vue')
    assert.match(sendPokeMatch[0], /buildPokeRequest\(/)
    assert.doesNotMatch(sendPokeMatch[0], /group_id:\s*chat\.show\.id/)

    const msgSource = readFileSync(
        new URL('../src/renderer/src/function/msg.ts', import.meta.url),
        'utf8',
    )
    assert.match(msgSource, /resolvePokeNotice\(/)
    assert.match(msgSource, /friend_poke:\s*handlePokeNotice/)
    assert.match(msgSource, /group_poke:\s*handlePokeNotice/)
    assert.match(msgSource, /sendPoke:\s*\(/)

    const handlePokeMatch = msgSource.match(
        /function handlePokeNotice\([\s\S]*?\n\}/,
    )
    assert.ok(handlePokeMatch, 'handlePokeNotice should exist in msg.ts')
    assert.match(handlePokeMatch[0], /\n\s*msg\.sub_type = 'poke'/)
    assert.doesNotMatch(handlePokeMatch[0], /if\s*\(!msg\.sub_type\)/)
})
