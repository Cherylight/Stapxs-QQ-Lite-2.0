/*
 * @FileDescription: Websocket 底层模块
 * @Author: Stapxs
 * @Date: 2022/10/20
 * @Version: 1.0
 * @Description: 此模块主要处理 Websocket 交互相关功能
 */

import Option from './option'
import app from '@renderer/main'

import { reactive } from 'vue'
import { LogType, Logger, PopType, PopInfo } from './base'
import { dispatch, refreshMetaEventWatchdog, rememberHistoryBoundary, recoverActiveHistory } from './msg'

import { BotActionElem, LoginCacheElem, ConnectionHistoryItem } from './elements/system'
import { updateMenu } from '@renderer/function/utils/appUtil'

import { v4 as uuid } from 'uuid'
import { getMsgData } from './utils/msgUtil'
import { backend } from '@renderer/runtime/backend'
import { useSettingsStore } from '@renderer/state/settings'
import { useAuthStore } from '@renderer/state/auth'
import { useConnectionStore } from '@renderer/state/connection'

const logger = new Logger()
const popInfo = new PopInfo()

export let websocket: WebSocket | undefined = undefined
const WS_PROTOCOL = 'ws' + '://'
const WSS_PROTOCOL = 'wss' + '://'

function parseUrl(url: string) {
    try {
        return new URL(url)
    } catch (e) {
        if (e instanceof TypeError) return undefined
        throw e
    }
}

export function appendAccessToken(url: string, token?: string) {
    if (!token) return url
    const parsedUrl = parseUrl(url)
    if (parsedUrl) {
        parsedUrl.searchParams.set('access_token', token)
        return parsedUrl.toString()
    }

    const [baseUrl, hash = ''] = url.split('#')
    const tokenParam = `access_token=${encodeURIComponent(token)}`
    const hashSuffix = hash ? `#${hash}` : ''
    const nextUrl = baseUrl
        .replace(/([?&])access_token=[^&]*/, `$1${tokenParam}`)
    if (nextUrl !== baseUrl) return nextUrl + hashSuffix
    const sep = baseUrl.includes('?') ? '&' : '?'
    return `${baseUrl}${sep}${tokenParam}${hashSuffix}`
}

export function decodeStoredToken(token: string): string
export function decodeStoredToken(token: undefined): undefined
export function decodeStoredToken(token: string | undefined) {
    if (token === undefined) return undefined
    if (token === '') return ''
    try {
        return decodeURIComponent(token)
    } catch (e) {
        if (!(e instanceof URIError)) throw e
        return token
    }
}

function normalizeConnectionHistory(history: unknown[]) {
    return history.flatMap((item) => {
        if (typeof item !== 'object' || item === null) return []
        const historyItem = item as Partial<ConnectionHistoryItem>
        if (typeof historyItem.address !== 'string') return []
        return [{
            ...historyItem,
            address: historyItem.address,
            token: typeof historyItem.token === 'string'? decodeStoredToken(historyItem.token): '',
            lastConnected: typeof historyItem.lastConnected === 'number'? historyItem.lastConnected: 0
        }]
    })
}

function withWebSocketProtocol(address: string, secure: boolean) {
    return `${secure ? WSS_PROTOCOL : WS_PROTOCOL}${address}`
}

class TimeoutError extends Error {
    echo: string
    constructor(echo: string) {
        super()
        this.echo = echo
    }
}

type Connection = {
    address: string
    token?: string
    url: string
    id?: string
    open: boolean
    verified: boolean
    retries: number
    timer?: number
    stream?: EventSource
    buffered: string[]
}

export class Connector {
    private static current?: Connection
    private static active = true
    private static generation = 0
    private static noticeTimer?: number
    static recovery = reactive({ busy: false, visible: false, failed: false })

    static shouldWatchHeartbeat() {
        return backend.isDesktop() || (this.active && !document.hidden && !this.recovery.busy)
    }

    private static setRecovery(busy: boolean, failed = false) {
        const state = this.recovery
        if (busy && state.busy && !failed && !state.failed) return
        window.clearTimeout(this.noticeTimer)
        state.busy = busy
        state.failed = failed
        state.visible = failed
        if (busy && !failed) {
            this.noticeTimer = window.setTimeout(() => { state.visible = true }, 2000)
        }
    }

    private static stopWatch() {
        const store = useConnectionStore()
        clearTimeout(store.metaEventWatchTimer)
        store.metaEventWatchTimer = undefined
        store.metaEventTimeoutTriggered = false
    }

    // Retire the ID before closing. Even synchronous close callbacks are stale.
    private static retire(c: Connection) {
        const id = c.id
        c.id = undefined
        c.open = c.verified = false
        window.clearTimeout(c.timer)
        this.stopWatch()
        c.stream?.close()
        c.stream = undefined
        c.buffered.length = 0
        const old = websocket
        websocket = undefined
        old?.close()
        if (id && backend.isMobile()) {
            void backend.call('Onebot', 'onebot:close', false, { connectionId: id, cancel: true })
        }
        for (const cancel of this.cancellations.values()) cancel()
    }

    private static start(c: Connection) {
        if (!this.active || c !== this.current || c.id) return
        window.clearTimeout(c.timer)
        const id = c.id = uuid()
        login.creating = !login.status
        if (login.status) this.setRecovery(true)
        const fail = (code = 1006) => {
            if (c.id === id) this.failed(c, code)
        }
        c.timer = window.setTimeout(fail, 10000)
        const opened = () => this.receiveEvent('onopen', id, '')
        const message = (event: MessageEvent) => this.receiveEvent('onmessage', id, event.data)
        try {
            if (backend.isMobile()) {
                void backend.call('Onebot', 'onebot:connect', true, {
                    url: c.url, connectionId: id,
                }).then(ok => { if (ok !== true) fail() }, () => fail())
            } else if (import.meta.env.VITE_APP_SSE_MODE === 'true') {
                if (import.meta.env.VITE_APP_SSE_SUPPORT === 'false') return opened()
                const stream = c.stream = new EventSource(appendAccessToken(import.meta.env.VITE_APP_SSE_EVENT_ADDRESS, c.token))
                stream.onmessage = message
                stream.onopen = opened
                // Close before retrying so EventSource and Connector never race.
                stream.onerror = () => fail()
            } else {
                const socket = websocket = new WebSocket(c.url)
                socket.onopen = opened
                socket.onmessage = message
                socket.onclose = event => fail(event.code)
            }
        } catch {
            fail()
        }
    }

    private static failed(c: Connection, code: number) {
        if (login.status && c.verified) rememberHistoryBoundary()
        this.retire(c)
        login.creating = false
        if (!login.status || [1008, 4001, 4003, 4401, 4403].includes(code)) {
            this.current = undefined
            this.setRecovery(false)
            this.onclose(code, undefined, c.address, c.token, false)
            return
        }
        if (!this.active) return
        if (c.retries >= 5) return this.setRecovery(true, true)
        this.setRecovery(true)
        const delay = Math.min(1000 * 2 ** c.retries, 8000)
        c.timer = window.setTimeout(() => {
            if (!this.active || this.current !== c || c.id) return
            c.retries++
            this.start(c)
        }, delay)
    }

    static retryNow() {
        const c = this.current
        if (!c || !this.active || c.id) return
        c.retries = 0
        this.start(c)
    }

    static receiveEvent(type: string, id: string, data: string) {
        const c = this.current
        if (!c || id !== c.id) return
        if (type === 'onclose') {
            this.failed(c, Number(JSON.parse(data).code))
        } else if (type === 'onopen') {
            if (c.open) return
            c.open = true
            window.clearTimeout(c.timer)
            if (login.status) void this.probe(c)
            else {
                c.timer = window.setTimeout(() => {
                    if (c.id === id && !c.verified) this.failed(c, 1006)
                }, 15000)
                this.onopen(c.address, c.token)
            }
        } else if (type === 'onmessage') {
            this.onmessage(data)
        }
    }

    static authenticated() {
        const c = this.current
        if (!c) return
        c.verified = true
        c.retries = 0
        window.clearTimeout(c.timer)
        login.creating = false
        this.setRecovery(false)
        refreshMetaEventWatchdog(useConnectionStore().heartbeatTime)
    }

    private static async probe(c: Connection) {
        const generation = ++this.generation
        const id = c.id
        const valid = () => this.active && generation === this.generation && c.id === id
        this.stopWatch()
        this.setRecovery(true)
        try {
            const result = await this.callRawApi('get_login_info', {}, 5000)
            if (!valid()) return
            if ([401, 403].includes(Number(result.retcode))) return this.failed(c, 1008)
            if (result.status === 'failed' || Number(result.retcode ?? 0) !== 0 || !result.data?.user_id) {
                return this.failed(c, 1006)
            }
            if (String(result.data.user_id) !== String(useAuthStore().loginInfo.uin)) {
                return this.failed(c, 1008)
            }
            this.authenticated()
            for (const message of c.buffered.splice(0)) this.onmessage(message)
            void recoverActiveHistory(valid)
        } catch {
            if (valid()) this.failed(c, 1006)
        }
    }

    static setActive(active: boolean, release = false) {
        if (this.active === active && !release) return
        this.active = active
        this.generation++
        const c = this.current
        if (!c) return
        if (!active) {
            if (login.status && c.verified) rememberHistoryBoundary()
            this.stopWatch()
            window.clearTimeout(c.timer)
            if (release || !c.verified) this.retire(c)
            return
        }
        if (this.recovery.failed) return
        if (c.stream && c.stream.readyState !== EventSource.OPEN) this.retire(c)
        if (websocket && websocket.readyState !== WebSocket.OPEN) this.retire(c)
        if (!c.id) this.start(c)
        else if (c.open && login.status) void this.probe(c)
    }

    static create(address: string, token?: string, _wss?: boolean) {
        const withoutProtocol = address.replace(/^(wss?|https?):\/\//, '')
        if (!withoutProtocol.includes('/')) address += '/'
        login.creating = true
        if (backend.isDesktop()) {
            window.setTimeout(() => { login.creating = false }, 10000)
            void backend.call('Onebot', 'onebot:connect', false, { address, token })
            return
        }
        if (this.current) this.retire(this.current)
        this.setRecovery(false)
        const secure = backend.isWeb() && document.location.protocol === 'https:'
        const explicit = /^wss?:\/\//.test(address)
        const url = explicit ? address : withWebSocketProtocol(address, secure)
        if (backend.isWeb()) useSettingsStore().connectSsl = url.startsWith(WSS_PROTOCOL)
        this.current = { address, token, url: appendAccessToken(url, token), open: false, verified: false, retries: 0, buffered: [] }
        this.start(this.current)
    }

    // 连接事件 =====================================================

    static onopen(address: string, token: string | undefined) {
        const settingsStore = useSettingsStore()
        logger.add(LogType.WS, '连接成功')
        // 保存登录信息
        Option.save('address', address)
        // 保存密钥
        if (
            settingsStore.sysConfig.save_password &&
            settingsStore.sysConfig.save_password != ''
        ) {
            Option.save('save_password', token)
        }
        // 清空应用通知
        popInfo.clear()
        // 加载初始化数据
        // PS：标记登陆成功在获取用户信息的回调位置，防止无法获取到内容
        Connector.send('get_version_info', {}, 'getVersionInfo')
        // 更新菜单
        updateMenu({
            parent: 'account',
            id: 'logout',
            action: 'visible',
            value: 'true',
        })
    }

    static onmessage(message: string) {
        const data = JSON.parse(message)
        const c = this.current
        if (login.status && c && !c.verified && !this.pendingReplies.has(data.echo)) {
            // Hold live events until this new socket proves its identity.
            if (data.echo === undefined && c.buffered.length < 256) c.buffered.push(message)
            return
        }
        logger.add(LogType.WS, 'GET：', data)
        const echo = data.echo
        if (echo === undefined) {
            dispatch(data)
            return
        }
        if (typeof echo !== 'string' || !echo) return
        delete data.echo
        if (echo.startsWith('send_')) {
            dispatch(data, echo.slice(5))
            return
        }
        this.pendingReplies.get(echo)?.(data)
    }

    private static cancellations = new Map<string, () => void>()
    private static pendingReplies = new Map<string, (data: any) => void>()

    private static request(action: string, args: { [key: string]: any }, timeout = 50000): Promise<any> {
        if (this.recovery.busy && action !== 'get_login_info') return Promise.reject(new Error('连接恢复中'))
        const echo = uuid()
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                clearPending()
                reject(new TimeoutError(echo))
            }, timeout)
            const clearPending = () => {
                clearTimeout(timer)
                this.pendingReplies.delete(echo)
                this.cancellations.delete(echo)
            }
            this.cancellations.set(echo, () => {
                clearPending()
                reject(new TimeoutError(echo))
            })
            this.pendingReplies.set(echo, data => {
                clearPending()
                resolve(data)
            })

            try {
                if (import.meta.env.VITE_APP_SSE_MODE === 'true') {
                    this.sendSeeMod(action, args, echo)
                } else {
                    this.sendRaw(action, args, echo)
                }
            } catch (error) {
                clearPending()
                reject(error)
            }
        })
    }

    static onclose(
        code: number,
        msg: string | undefined,
        address: string,
        token: string | undefined,
        autoReconnect = true,
    ) {
        const { $t } = app.config.globalProperties
        const connectionStore = useConnectionStore()

        if (connectionStore.metaEventWatchTimer) {
            clearTimeout(connectionStore.metaEventWatchTimer)
            connectionStore.metaEventWatchTimer = undefined
        }
        connectionStore.metaEventTimeoutTriggered = false
        websocket = undefined
        updateMenu({ parent: 'account', id: 'logout', action: 'visible', value: 'false' })
        updateMenu({ parent: 'account', id: 'userName', action: 'label', value: $t('连接') })

        switch (Number(code)) {
            case 1008:
            case 4001:
            case 4003:
            case 4401:
            case 4403:
                popInfo.add(PopType.ERR, '连接被拒绝或账号已变化，请重新登录')
                break
            case 1000:
                popInfo.add(PopType.INFO, $t('连接已断开') + (msg ? (': ' + msg.replace(':', ' - ')) : ''), false)
                break // 正常关闭
            case 1006: {
                // 非正常关闭，尝试重连
                popInfo.add(PopType.ERR, $t('连接失败') + ': ' + $t('连接异常关闭'), false)
                if (!autoReconnect) break
                if (login.status) {
                    this.create(address, token, undefined)
                } else {
                    // PS：由于创建连接失败也会触发此事件，所以需要判断是否已经登录
                    // 尝试使用 ws 连接
                    this.create(address, token, false)
                }
                break
            }
            case 1015: {
                // TLS 错误，尝试使用 ws 连接
                popInfo.add(PopType.ERR, $t('连接失败') + ': ' + $t('TLS错误'), false)
                if (autoReconnect) this.create(address, token, false)
                break
            }
            default: {
                login.creating = false
                const detail = !autoReconnect && msg ? msg + ' (' + code + ')' : $t('未知的错误 {code}',{ code: code })
                popInfo.add(PopType.ERR, $t('连接失败') + ': ' + detail, false)
            }
        }

        logger.error(null, $t('连接失败') + ': ' + code)
        login.creating = false
        login.status = false
    }

    // 连接器操作 =====================================================

    /**
     * 正常断开 Websocket 连接
     */
    static close() {
        if (backend.isDesktop()) {
            void backend.call('Onebot', 'onebot:close', false)
            return
        }
        const c = this.current
        if (!c) return
        this.retire(c)
        this.current = undefined
        this.setRecovery(false)
        this.onclose(1000, undefined, c.address, c.token, false)
    }

    static forceDisconnect(reason: string) {
        const c = this.current
        if (c?.id) this.failed(c, 1006)
        else if (backend.isDesktop()) this.onclose(1006, reason, login.address, login.token)
    }

    /**
     * 调用 api
     * TODO 标准API适配
     * @param api  api名称,该api应该为映射Map里存在的键
     * @param args 参数
     * @returns undefined 表示无此API, null表示调用失败, 其余为经getMsgData过滤的返回值
     */
    static async callApi(api: string, args: {[key: string]: any}, timeout?: number): Promise<any|undefined|null>{
        const authStore = useAuthStore()
        const apiMap = authStore.jsonMap[api]
        if (!apiMap) {
            logger.debug(`${authStore.jsonMap.name} 未适配 API ${JSON.stringify(api)}`)
            return undefined
        }

        try{
            const re = await this.request(apiMap.name, args, timeout)
            return getMsgData(api, re, apiMap)
        }catch (e) {
            if (e instanceof TimeoutError) {
                logger.error(e, `API ${api} 请求超时`)
            }else {
                logger.error(e as Error, `API ${api} 请求失败`)
            }
        }
        return null
    }

    /**
     * 调用不在 pathMap 中的 OneBot API 并等待对应 echo。
     */
    static async callRawApi(
        action: string,
        args: { [key: string]: any },
        timeout = 50000,
    ): Promise<any> {
        return this.request(action, args, timeout)
    }

    /**
     * 发送 Websocket 消息
     * @param name 事件名
     * @param value 参数
     * @param echo 回调名
     * @deprecated 该函数看似在掉api,其实还有去指定对象调用回调函数,无法拿到api返回值
     */
    static send(
        name: string,
        value: { [key: string]: any },
        echo: string = name,
    ) {
        echo = 'send_' + echo
        if(import.meta.env.VITE_APP_SSE_MODE == 'true') {
            // 使用 http POST 请求 /api/$name,body 为 json
            this.sendSeeMod(name,value,echo)
        } else {
            this.sendRaw(name, value, echo)
        }
    }
    /**
     * 使用 see 模式发请求，请求结果会一并送到onmessage方法上
     * @param name api名称
     * @param args 参数
     * @param echo 回调标识
     */
    static sendSeeMod(
        name: string,
        args: { [key: string]: any },
        echo: string = name,
    ) {
        if (this.recovery.busy && name !== 'get_login_info') return
        const attempt = this.current?.id
        fetch(`${import.meta.env.VITE_APP_SSE_HTTP_ADDRESS}/${name}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': login.token,
            },
            body: JSON.stringify(args),
        }).then(async (response) => {
            if (response.ok) {
                try {
                    const data = await response.json()
                    if (!attempt || attempt !== this.current?.id) return
                    data.echo = echo
                    this.onmessage(JSON.stringify(data))
                } catch (e) {
                    logger.error(null, `API ${name} 返回非 JSON 数据`)
                }
            }
        }).catch((error) => {
            logger.error(error, ` 请求 API ${name} 失败`)
        })
    }
    /**
     * 使用 ws 模式发请求，请求结果会送到onmessage方法上
     * @param name api名称
     * @param args 参数
     * @param echo 回调标识
     */
    static sendRaw(
        name: string,
        args: { [key: string]: any },
        echo: string = name,
    ) {
        const actionData: BotActionElem = {
            action: name,
            params: args,
            echo: echo,
        }
        const json = JSON.stringify(actionData)
        // 发送
        if (this.recovery.busy && name !== 'get_login_info') return
        if (backend.isMobile()) {
            void backend.call('Onebot', 'onebot:send', false, { data: json, connectionId: this.current?.id })
        } else if (backend.isDesktop()) {
            backend.call('Onebot', 'onebot:send', false, json)
        } else if (websocket?.readyState === WebSocket.OPEN) {
            websocket.send(json)
        }

        if (Option.get('log_level') === 'debug') {
            logger.add(LogType.DEBUG, 'PUT：', JSON.parse(json))
        } else {
            logger.add(LogType.WS, 'PUT：', JSON.parse(json))
        }
    }
    static sendRawJson(str: string) {
        const json = JSON.parse(str)
        this.sendRaw(
            json.action,
            json.params,
            json.echo,
        )
    }
}

export const login: LoginCacheElem = reactive({
    quickLogin: [],
    status: false,
    address: '',
    token: '',
    creating: false,
    connectionHistory: [],
})

/**
 * 加载连接历史
 */
export function loadConnectionHistory(): ConnectionHistoryItem[] {
    const historyStr = Option.get('connection_history')
    if (historyStr && typeof historyStr === 'string') {
        try {
            const history = JSON.parse(historyStr)
            if (Array.isArray(history)) {
                return normalizeConnectionHistory(history)
            }
        } catch (e) {
            logger.error(e as Error, '加载连接历史失败')
        }
    }
    // 如果是数组直接返回（Option.get 已经解析过）
    if (Array.isArray(historyStr)) {
        return normalizeConnectionHistory(historyStr)
    }
    // 返回空数组作为默认值
    return []
}

/**
 * 保存连接历史
 */
function saveConnectionHistory(history: ConnectionHistoryItem[]) {
    Option.save('connection_history', JSON.stringify(history))
}

/**
 * 保存当前连接到历史
 */
export function saveConnectionToHistory(address: string, token: string, uin?: string, nickname?: string) {
    const settingsStore = useSettingsStore()
    // 确保 connectionHistory 已初始化
    if (!login.connectionHistory) {
        login.connectionHistory = []
    }
    const history = login.connectionHistory

    // 查找是否已存在（只根据 address 匹配）
    const existingIndex = history.findIndex(item =>
        item.address === address
    )

    const newItem: ConnectionHistoryItem = {
        address,
        token: (settingsStore.sysConfig.save_password &&
            settingsStore.sysConfig.save_password != '') ? token : '',
        uin,
        nickname,
        lastConnected: Date.now()
    }

    if (existingIndex !== -1) {
        // 更新已存在的记录（信息按最新的为准）
        history[existingIndex] = newItem
    } else {
        // 添加新记录
        history.unshift(newItem)
        // 保持最多 10 条历史记录
        if (history.length > 10) {
            history.pop()
        }
    }

    saveConnectionHistory(history)
}

/**
 * 从历史中加载连接信息
 */
export function loadConnectionFromHistory(item: ConnectionHistoryItem) {
    login.address = item.address
    login.token = item.token
}

/**
 * 删除历史记录
 */
export function deleteConnectionHistory(index: number) {
    if (!login.connectionHistory) {
        return
    }
    const history = login.connectionHistory
    if (index >= 0 && index < history.length) {
        history.splice(index, 1)
        saveConnectionHistory(history)
    }
}
