import { backend } from '@renderer/runtime/backend'
import { Logger } from '../base'
import { getApi, getForegroundToneGridFromImageUrl } from './systemUtil'
import jp from 'jsonpath'

export const linkView = {
    // 禁用 B 站链接直连解析：api.bilibili.com 在 Web 端受 CORS/403 拦截，会阻塞或拖慢消息队列加载
    async bilibili(_url: string) {
        return null
    },

    async music163(url: string) {
        const logger = new Logger()

        const urlObj = new URL(url)
        const params = new URLSearchParams(urlObj.search)
        const id = params.get('id')
        if(id != null) {
            logger.info(`[linkView] 获取获取网易云音乐歌曲 ID：${id}`)
            const baseUrl = import.meta.env.VITE_APP_163_MUSIC_API
            try {
                const responseDetail = await getApi(baseUrl + '/song/detail?ids=' + id)
                const responseUrl = await getApi(baseUrl + '/song/url?id=' + id)

                const getData = {
                    detail: responseDetail,
                    url: responseUrl,
                }
                const colorInfo = await getForegroundToneGridFromImageUrl(backend.proxyUrl(jp.query(getData['detail'], '$..al.picUrl')[0]), 0.4)
                const finalData = {
                    type: 'music163',
                    sub_type: 'song',
                    data: {
                        id: id,
                        play_link: jp.query(getData['url'], '$..url')[0],
                        cover: jp.query(getData['detail'], '$..al.picUrl')[0],
                        cover_light: colorInfo[1][1] == 'light',
                        info: {
                            name: jp.query(getData['detail'], '$..name')[0],
                            author: jp.query(getData['detail'], '$..ar[*].name'),
                            time: jp.query(getData['detail'], '$..dt')[0] / 1000,
                            free: jp.query(getData['url'], '$..freeTrialInfo')[0] != null ? {
                                start: jp.query(getData['url'], '$..freeTrialInfo')[0].start,
                                end: jp.query(getData['url'], '$..freeTrialInfo')[0].end,
                            } : null
                        }
                    }
                }
                logger.info('[linkView] 预览网易云音乐成功')
                return finalData
            } catch (error) {
                logger.error(error as Error, '[linkView] 预览网易云音乐失败')
            }
        }
        return null
    }
}
