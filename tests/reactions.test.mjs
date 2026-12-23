import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive } from 'vue'
import { applyReaction } from '../src/renderer/src/function/utils/reactions.ts'

function activeChat() {
    return reactive({
        chatInfo: { show: { type: 'group', id: 42 } },
        messageList: [{ message_id: '-345' }],
    })
}

const notice = {
    self_id: '1', group_id: '42', message_id: -345, user_id: 1,
    is_add: true, likes: [{ emoji_id: '66', count: 2 }],
}

test('merge changes by emoji and remove only the cancelled reaction', () => {
    const chat = activeChat()
    applyReaction(chat, 1, notice)
    applyReaction(chat, 1, { ...notice, user_id: 2, likes: [{ emoji_id: 12, count: 1 }, { emoji_id: 0xd800 }] })
    assert.deepEqual(chat.messageList[0].emoji_like, [
        { id: 66, count: 2, mine: true }, { id: 12, count: 1, mine: false },
    ])
    applyReaction(chat, 1, { ...notice, is_add: false, likes: [{ emoji_id: 66, count: 0 }] })
    assert.deepEqual(chat.messageList[0].emoji_like, [{ id: 12, count: 1, mine: false }])
})

test('send result and self notice count once in either order', () => {
    const ack = { ...notice, likes: [{ emoji_id: 66 }] }
    for (const events of [[ack, notice], [notice, ack]]) {
        const chat = activeChat()
        for (const event of events) applyReaction(chat, 1, event)
        assert.deepEqual(chat.messageList[0].emoji_like, [{ id: 66, count: 2, mine: true }])
    }
})

test('ignore notices outside the current account, group and loaded messages', () => {
    const chat = activeChat()
    for (const mismatch of [{ self_id: 2 }, { group_id: 3 }, { message_id: 4 }]) {
        applyReaction(chat, 1, { ...notice, ...mismatch })
    }
    chat.chatInfo.show.type = 'user'
    applyReaction(chat, 1, notice)
    assert.equal(chat.messageList[0].emoji_like, undefined)
})

test('NapCat refresh fills other totals and retains the self marker', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const chat = activeChat()
    applyReaction(chat, 1, notice, async () => ({
        ...notice, emoji_likes_list: [{ emoji_id: 66, likes_cnt: 2 }, { emoji_id: '12', likes_cnt: '3' }],
    }))
    t.mock.timers.tick(400)
    await Promise.resolve()
    assert.deepEqual(chat.messageList[0].emoji_like, [
        { id: 66, count: 2, mine: true }, { id: 12, count: 3, mine: false },
    ])
})

test('late refresh cannot overwrite a newer notice or restore a reloaded message', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    for (const reload of [true, false]) {
        const chat = activeChat()
        const original = chat.messageList[0]
        applyReaction(chat, 1, notice, async () => ({
            ...notice, emoji_likes_list: [{ emoji_id: 66, likes_cnt: 9 }],
        }))
        t.mock.timers.tick(400)
        if (reload) chat.messageList = [{ message_id: '-345' }]
        else applyReaction(chat, 1, { ...notice, likes: [{ emoji_id: 66, count: 3 }] })
        await Promise.resolve()
        assert.equal(original.emoji_like[0].count, reload ? 2 : 3)
        if (reload) assert.equal(chat.messageList[0].emoji_like, undefined)
    }
})

for (const [before, after] of [[1, 2], [2, 1]]) {
    test(`stale get_msg cannot undo a ${before} -> ${after} notice`, async t => {
        t.mock.timers.enable({ apis: ['setTimeout'] })
        const chat = activeChat()
        applyReaction(chat, 1, { ...notice, likes: [{ emoji_id: 66, count: before }] })
        applyReaction(chat, 1, {
            ...notice, is_add: after > before, likes: [{ emoji_id: 66, count: after }],
        }, async () => ({ ...notice, emoji_likes_list: [{ emoji_id: 66, likes_cnt: before }] }))
        t.mock.timers.tick(400)
        await Promise.resolve()
        assert.deepEqual(chat.messageList[0].emoji_like, [{ id: 66, count: after, mine: after > before }])
    })
}

test('a snapshot can correct an estimate when the notice has no total', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const chat = activeChat()
    applyReaction(chat, 1, { ...notice, likes: [{ emoji_id: 66 }] }, async () => ({
        ...notice, emoji_likes_list: [{ emoji_id: 66, likes_cnt: 4 }],
    }))
    t.mock.timers.tick(400)
    await Promise.resolve()
    assert.deepEqual(chat.messageList[0].emoji_like, [{ id: 66, count: 4, mine: true }])
})

test('a cancellation and its self notice subtract once in either order', () => {
    for (const ackFirst of [true, false]) {
        for (const total of [1, 3]) {
            const chat = activeChat()
            applyReaction(chat, 1, { ...notice, likes: [{ emoji_id: 66, count: total }] })
            const ack = { ...notice, is_add: false, likes: [{ emoji_id: 66 }] }
            const update = { ...ack, likes: [{ emoji_id: 66, count: total - 1 }] }
            for (const event of ackFirst ? [ack, update] : [update, ack]) applyReaction(chat, 1, event)
            assert.deepEqual(chat.messageList[0].emoji_like, total === 1 ? [] : [{ id: 66, count: total - 1, mine: false }])
        }
    }
})
