import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('linkViewUtil disables bilibili parser without invoking fetch', () => {
    const linkViewSource = readFileSync(
        new URL('../src/renderer/src/function/utils/linkViewUtil.ts', import.meta.url),
        'utf8',
    )

    assert.doesNotMatch(linkViewSource, /https:\/\/api\.bilibili\.com/)
    assert.match(linkViewSource, /async bilibili\(_url:\s*string\)\s*\{\s*return null\s*\}/)
})

test('option.ts, OptFunction.vue, and MsgBody.vue wire close_link_preview and disable bilibili preview', () => {
    const optionSource = readFileSync(
        new URL('../src/renderer/src/function/option.ts', import.meta.url),
        'utf8',
    )
    const optFunctionSource = readFileSync(
        new URL('../src/renderer/src/pages/options/OptFunction.vue', import.meta.url),
        'utf8',
    )
    const msgBodySource = readFileSync(
        new URL('../src/renderer/src/components/MsgBody.vue', import.meta.url),
        'utf8',
    )

    assert.match(optionSource, /close_link_preview:\s*false,/)
    assert.match(optFunctionSource, /<header>\{\{\s*\$t\('聊天选项'\)\s*\}\}<\/header>[\s\S]*?\$t\('关闭链接预览'\)[\s\S]*?v-model="settingsStore\.sysConfig\.close_link_preview"/)

    assert.match(msgBodySource, /!isDebugMsg && !settingsStore\.sysConfig\.close_link_preview && pageViewInfo/)
    assert.match(msgBodySource, /linkList !== null && !gotLink\.value && !isDebugMsg && !settingsStore\.sysConfig\.close_link_preview/)
    assert.match(msgBodySource, /if \(settingsStore\.sysConfig\.close_link_preview === true\) return/)

    const showLinkListMatch = msgBodySource.match(/const showLinkList\s*=\s*\{[\s\S]*?\}/)
    assert.ok(showLinkListMatch)
    assert.doesNotMatch(showLinkListMatch[0], /bilibili/)
    assert.match(msgBodySource, /catch \(err\) \{\s*logger\.add\(LogType\.DEBUG, 'Link View failed: ', err\)/)
})
