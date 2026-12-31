# 移动 Web 优先的 OneBot 连接恢复与客户端兜底

基于 624bc3c 的静态审查。优先覆盖 Safari、Chrome 及主屏幕入口，其次覆盖 Capacitor。尚无真机抓包、服务端日志或实测耗时。下文的超时及验收目标是实验起点。

## P0–P1 实施记录

已在 Connector 中统一 Web 与 Capacitor 调度，iOS 插件和渲染层需要同步发布。WebSocket 与 EventSource 各自只保留一个实例。SSE 报错会先关闭旧流，再由 Connector 退避重建，避免浏览器和应用同时重试。前台以 get_login_info 校验标准 OneBot user_id。已打开的 SSE 流仍需依靠事件或心跳判断下行是否正常。客户端新连接验证期间最多暂存 256 条实时事件。重试耗尽后可手动重试。

热恢复保留页面、聊天和输入。文档被重新创建时，用 sessionStorage 保存 24 小时内的端点、账号、标签和联系人标识，登录后按联系人列表恢复。不会额外保存令牌、消息或草稿。新窗口、独立存储或系统清除会话存储时无法恢复。跨启动持久化和冷启动滚动锚点重建留待后续。

## P2 消息主页增量刷新

回到消息列表并通过身份校验后，复用首登的最近会话查询。NapCat 使用 `get_recent_contact({})` 的服务端默认窗口，按会话去重，并为窗口内会话和置顶会话各取最新一条消息。增量合并保留既有会话及其置顶、未读和高亮状态。新会话即使尚未出现在通讯录中也会创建。窗口为空时不清空列表。迟到的预览不能回退实时消息或覆盖下一轮恢复结果。没有最近会话接口的适配器只能刷新已知的置顶会话。消息主页只刷新预览，进入聊天后再按历史分页读取正文。

## P2 当前会话补读

进入后台或确认断线时保留当前会话最后一条正式消息的 ID 和时间。在聊天页通过身份验证后，仅处理仍在查看的会话。恢复期间切换会话会重新获取最近 20 条，原会话从最新一页向前找断点，以消息 ID 去重并与实时推送合并。翻阅历史时保留阅读位置，返回最新按钮累计新消息，已在底部则继续跟随。重复切后台、换会话或退出会使旧补读失效。单次恢复最多请求 32 页，无进展时停止。计数以实际取得的消息为准，受服务端保留范围和分页支持限制。此流程只补当前会话，不扫描所有联系人。

构建后用静态服务器在 5173 端口提供 dist，安装 Python Playwright 和 Chromium 的环境可执行 `python3 tests/connection-recovery.py`。测试拦截 WebSocket，模拟页面可见性切换，不需要真实账号。另运行 `npm run typecheck`、`node --test tests/*.test.mjs` 及 `npm run build`。真机、实际 PWA 冻结及原生构建仍待验证。以下为原始设计和验收建议。

## 决策

优先保证进程存活时用户能留在当前页。进入后台保留已打开的连接，暂停应用层超时判定和重试。回来后对原连接做一次业务探测，已知关闭就直接重连。首先在 Web Connector 内实现，借鉴现有 Android 的代次与退避逻辑。独立客户端仅补充原生生命周期信号和传输能力。第一期不引入新协议、常驻服务、推送网关、离线发送队列或新的网络库。

## 第一优先级 · Safari 和 Chrome

### 入口与运行环境

| 入口 | 实际行为与验证重点 |
| --- | --- |
| iOS Safari 标签页、主屏幕书签 | 书签可能启动浏览器页面。检查切换标签、锁屏、返回历史、新开页面。 |
| iOS 主屏幕 Web App | [WebKit 的 Safari 26 说明](https://webkit.org/blog/17333/)允许添加时关闭“作为 Web App 打开”。独立窗口也可能被回收，不能假设能直接读取 Safari 中保存的登录状态。 |
| Android Chrome 标签页、桌面快捷方式 | 快捷方式可能开新标签。验证重复点击、同站多标签、切后台后页面冻结与丢弃。 |
| Android 安装应用 | [安装结果](https://web.dev/learn/pwa/installation)可能为 WebAPK 或快捷方式等。检查系统任务切换和图标重启是否复用原文档。 |

vite.config.ts:23 启用 VitePWA autoUpdate。工作区 dist/manifest.webmanifest 声明 display=standalone、start_url=./，未列出 icons。dist/registerSW.js 注册 sw.js。需核对生产部署的 manifest、图标、HTTPS 和实际安装结果。用 matchMedia('(display-mode: standalone)') 与 iOS navigator.standalone 辅助记录启动方式，所有入口使用相同恢复策略。安装不提供后台持续执行保证，Service Worker 也不承担常驻连接。把版本更新触发的重新加载单列排查。

### 先区分三条恢复路径

1. **原文档还在**。document.visibilitychange 转 hidden 时同步更新代次，暂停超时和重试，保留 OPEN 连接。后台若收到消息仍可处理，但禁止重新挂起看门狗。回 visible 后仅对有连接意图的实例执行一次恢复。短切且已收到本轮有效业务响应可复用结果。不要把 blur 当作离开。
2. **历史导航与冻结**。window.pagehide 或支持时的 document.freeze 先使旧连接失效，再静默释放传输，保留会话意图，避免阻碍往返缓存。window.pageshow 的 persisted=true 表示从往返缓存恢复，document.resume 仅作增强。等待页面可见再启动。首次 pageshow 不重复执行自动登录。普通 hidden 无需主动关闭。参考 [Chrome 页面生命周期](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)和 [MDN WebSocket 导航建议](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API/Writing_WebSocket_client_applications)。
3. **新文档或进程重建**。移动浏览器可能完全不触发卸载回调。App.vue:1138 的 beforeunload 只有开发环境关闭连接。平时在页面、会话、滚动锚点变化时节流保存，hidden 时尽力补写。优先 sessionStorage 处理同标签重载，跨启动按需使用 IndexedDB，按实例、账号和窗口隔离，设置过期时间。草稿涉及隐私，遵循已有保存偏好，默认不新增持久化凭证或消息正文。App.vue:985–996 复用 auto_connect 与已授权凭证，缺凭证或禁止自动连接时保留登录选择，身份确认后再恢复页面。退出清理快照。存储被清除时无法保证恢复。

所有触发源汇入 Connector 内一个恢复函数。以文档、连接意图和代次为边界，复用正在执行的探测或握手。online 只在可见且等待网络时提前一次退避，offline 只作提示。恢复时先废弃旧计时器，回调执行前再检查当前 socket、代次和可见性。若冻结期间没有收到 hidden，超时后先探测再判死。每个页面最多一个有效连接，暂不做跨标签选主。若服务端只允许单连接，先验证多窗口互踢，明确被替换时停止自动争抢。

### Web 代码改动落点

以下路径相对 src/renderer/src。优先调整现有方法，不增加第二个连接管理器。

| 位置 | 当前风险 | 建议 |
| --- | --- | --- |
| App.vue 挂载与卸载，function/connect.ts:122，function/msg.ts:299 | Web 未接入页面生命周期，过期 watchdog 可能抢先关闭连接 | 在 Web 根组件绑定并对称解绑，初始读取 visibilityState。后台同时拦截定时器创建和触发。 |
| connect.ts:310–361、440–492 | websocket ??= 可能复用关闭中的对象。error 和 close 可各弹一次。1006 直接 create，省略 wss 参数还会重置计数 | 每次创建捕获局部 socket，所有回调校验身份。error 记诊断，close 或握手超时统一结算一次，保留上次成功协议。构造异常单独捕获。 |
| connect.ts:270–280、500–526 | 10 秒计时器只清 creating，显式 close 带退出提示 | 超时必须废弃对应尝试。区分用户退出、页面暂停和故障替换，后两者不要调用带退出副作用的 close。 |
| connect.ts:411–425、661–672 | 有对象就 send，匹配 echo 就 resolve | OPEN 才发送探测，CONNECTING 等待已有握手，CLOSING/CLOSED 或无对象直接替换。浏览器 JS 无协议 Ping API，复用 get_login_info 并校验响应和身份。写操作须等业务就绪。 |
| connect.ts:287–309、626–650 | EventSource 是局部变量，错误会弹窗，每次 open 都走登录初始化。HTTP POST 正常无法证明下行事件流健康 | 持有单个 EventSource 引用，CONNECTING 交给浏览器自动重试，不叠加 WebSocket 重试。后台若需停止自动重试则显式 close，恢复后只创建一次。OPEN 等待已有事件或约定心跳，无心跳约定不能仅凭安静判死。CLOSED 先检查主动终止或服务端停流。纯 HTTP 模式仅刷新数据。 |

### Web 验收先于客户端

四类入口分别跑下文的热恢复用例，额外覆盖前进后退、连续点击图标、双窗口、页面丢弃、存储不可用、离线恢复和版本更新。记录文档随机 ID、display-mode、pageshow.persisted、可用时的 document.wasDiscarded、事件顺序和每轮实际建连数。以文档 ID 区分重载与原页面恢复。模拟重复 visible/pageshow/online 时仅发一次探测，健康连接零新建，旧 close 不清新连接。SSE 单测 HTTP 成功但下行中断。无授权凭证的冷启动不得自动登录。先在 Web 验证，再将同一调度接入 Capacitor。

## 第二优先级 · 独立客户端兜底

| 场景 | 系统边界与选择 |
| --- | --- |
| iOS 普通聊天 | [Apple 后台执行模式](https://developer.apple.com/documentation/xcode/configuring-background-execution-modes)说明后台通常会被挂起。[后台任务](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app)由系统调度。AppDelegate.swift:22–115 的刷新请求无法保证按心跳周期唤醒。缩短 Timer 无法保证挂起期间发包。不要为保活声明音频或 VoIP。 |
| Android | [Doze 与 App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby)可能限制网络。短切后台不必主动断开。普通切应用不能直接归因于 Doze。若考虑前台服务，需核对[服务类型](https://developer.android.com/develop/background-work/services/fgs/service-types)和[时限](https://developer.android.com/develop/background-work/services/fgs/timeout)，不能假设 dataSync 可无限运行。 |
| 进程或 WebView 被回收 | 内存状态丢失。另做按实例和账号隔离的页面、会话、草稿和锚点恢复，身份确认后才展示。若要求后台及时提醒，另评估服务端 APNs/FCM 与隐私成本。 |

## 代码证据与因果边界

以下渲染层路径相对 src/renderer/src，Swift 路径相对 ssqq.capacitor-onebot-connector/ios/Sources/OnebotPlugin。

1. WebSocketClient.swift:85–170 将后台 Ping 周期从 30 秒调到 60 秒。resume 后立即设置 isConnected，首次 Ping 成功才通知 open。回前台只检查这个布尔值，半开连接可能被误认为可用。仅凭几十秒的症状不能判定是系统、代理空闲超时、服务端超时或客户端误杀。
2. function/utils/appUtil.ts:703–735 仅 Android 监听 appStateChange。function/connect.ts:122、530–554 和 function/msg.ts:299–320 表明 iOS 的 OneBot 心跳超时仍能走 forceDisconnect → onclose(1006)。挂起期间到期的计时器可能在恢复时先于新消息执行。
3. Swift 的前台回调、Ping 失败和 receive 失败后的延迟任务都可 connect。WebSocketClient.swift:215 起还会上报关闭，JS 对 1006/1015 可再次 create。Onebot.swift:14–39 异步替换 client，close 后仍保留引用。存在旧回调干扰、新旧任务重叠、退出后复连的风险。并非每种关闭码都会双重重试。
4. function/connect.ts:440–492 每次关闭都置 login.status=false。pages/Messages.vue:175 和 Friends.vue:127 会切换占位视图。App.vue:643 的 barMainClick 在未登录时选择 Home。另一路是 function/msg.ts:730–805 收到登录信息后无条件点击 bar-msg，明确切到 Messages。尚未证实断线本身直接调用 barMainClick。resetRimtime(false) 只重置部分状态，不能把所有中断归为清空聊天缓存。
5. function/base.ts:198 起 PopInfo.add 追加到共享列表，关闭提示传 false，长期保留。onopen 又延迟 300ms 全清，可能误删业务提示。Android 即使传 autoReconnect=false 也会进入公共提示和登录重置逻辑。
6. Android 已有 connectionId、前后台代次、10 秒握手超时、5 秒 get_login_info 和最多五次退避（function/connect.ts:126–242）。但 request 在收到匹配 echo 时直接 resolve（411–425），失败响应也能通过当前探测。finishAndroidAttempt 按 login.status 重置次数，若保留登录态却不改此处，可能无限重试。

## 跨端落地顺序

### 1. 先隔离 UI 副作用

- Web 和移动客户端区分已有会话和传输可用性。保留 login.status 表示已确认的用户会话，沿用现有连接对象记录恢复阶段。首次登录、显式退出、切换实例或账号仍走原流程。短断不改标签、菜单、聊天对象或草稿，不触发登录动画。检查所有依赖 login.status 的请求入口。
- 同一会话恢复绕开首次登录的 bar-msg.click、全量初始化和 popInfo.clear。用一个响应式连接状态提示，后台和前台前 2 秒静默，之后原位显示“正在恢复连接”，耗尽后原位提供重试。成功即移除。首次连接配置错误和明确鉴权失败及时提示。手动退出只反馈一次。
- 恢复期间保留输入，发送按钮明确显示暂不可用，底层阻止业务写入但允许探测和认证。未收到确认的发送标为结果未知，禁止自动重放。按旧连接清理 pendingReplies，避免跨连接超时误报。

### 2. Web 验证后接入原生传输

将 AndroidConnection 和 setAndroidActive 中的通用逻辑合入 Web 已验证的调度入口。Capacitor 使用 appStateChange 补充可见性信息，同一次恢复去重。Electron 保持原行为。先让 iOS 插件贯通 connect、send、close 和事件的 connectionId，同步更新 JS 分发，再移除 Swift 自动重试和前后台重连。原生串行管理 client，替换前使旧任务失效，回调校验任务身份，每次尝试只报一次终态。原生 Ping 如保留只上报故障。禁止两个调度器同时启用。

| 事件 | 动作 |
| --- | --- |
| 转后台 | 代次递增，清除看门狗、探测和退避计时器，取消未完成握手并记录意图。已打开连接可继续收包，后台关闭只记录失效。 |
| 回前台 | 重复 active 合并。无连接意图则退出。已断直接连接，存活未知则复用 callRawApi 探测一次。回调同时校验代次、连接 ID 和当前意图。 |
| 收到响应 | 按适配器解析 status、retcode 和账号标识，确认同一实例、协议和账号后才恢复可用，重新建立心跳基线。明确业务拒绝单独处理，不能把任意 echo 当作成功。 |
| 探测超时或传输失败 | 失效旧 ID，取消旧任务，首次立即建连。后续复用 1/2/4/8/8 秒退避，限制五次。只在业务验证成功后重置预算，快速切换不刷新预算，耗尽后允许手动重试。 |
| 重新打开 | 显式请求版本和身份并设响应期限。现有 getVersionInfo 仅在 !login.status 时继续，保留登录态后必须补恢复分支。未验明身份前不把新事件写入旧账号。身份改变时清理旧视图并重新初始化。 |
| 用户退出、切换、鉴权失败 | 先撤销原连接意图再关闭，迟到的事件全部丢弃。区分本地主动退出与远端 1000，按服务端终止原因决定是否恢复。TLS 校验失败停止，不自动降级明文。 |

注意 iOS 的 inactive 可能只是短暂系统遮罩。用 active 边沿去重，避免连续唤起并发探测。心跳超时回调也要检查代次和可见性，恢复后不能沿用旧截止时间。

### 3. 验证消息连续性

即使探测成功，也不能证明后台没有漏消息。优先使用已有适配器支持的当前会话历史接口，从最后确认消息附近拉取小段重叠历史，按账号、会话和稳定消息 ID 去重，合并实时事件。用户停在历史位置时固定锚点，原本在底部才跟随。再刷新最近会话摘要和未读。无历史能力时提供手动刷新并注明可能缺失，不能承诺完整补齐。

## 如何定位几十秒断线

在同一次复现中对齐客户端和服务端时间。记录进程启动 ID、WebView 启动 ID、连接随机 ID、代次、前后台边沿、最后收包、心跳截止、原生关闭码与错误域、重连发起方、探测结果、身份确认、页面变更来源和提示数量。记录耗时用单调时钟。避免记录消息、完整 URL 和 token，尤其先处理 WebSocketClient.swift:149 的 URL 日志。

- 服务端先在固定空闲时间关闭，核查代理与上游超时，对比直连和代理。只有确认此原因才调空闲阈值。
- 恢复瞬间首先出现 JS watchdog，服务端仍存活，对照关闭后台超时判定的构建。若旧 ID 在新 open 后仍报 close，检查任务替换和回调过滤。
- 进程或 WebView ID 变化，归为冷启动。记录 Home、Messages、占位视图各自出现次数，避免用一个“回首页”指标混合统计。

## 通用验收

自动化先用假时钟和模拟桥接覆盖旧 close 晚到、重复 active、探测中再后台、失败 echo、成功握手但身份超时、退出后延迟重试、账号变更、提示不误删和重试上限。回归 Web 和 Electron 首登与退出。

真机用无调试器的发布构建，iOS 和 Android 分别在聊天输入中、历史滚动中、设置页测试。后台 5/30/60/180 秒、锁屏、连续切换 20 次、Wi-Fi 切蜂窝、飞行模式后恢复、服务端重启、凭证失效、进程回收。Android 单独按官方文档强制 Doze 后退出再测。后台发送带序号的测试消息核对缺失与重复。

硬性目标为同账号热恢复零强制跳页、零草稿丢失、零重试弹窗、单个有效连接、退出后零重连、零自动重复发送。分别统计回前台到可发送和到消息同步完成的 P50/P95。正常网络下先以活连接 P95 一秒内、已知断开三秒内为目标。半开连接单独统计，现有五秒探测会占用恢复时间，依据实测延迟与误判率再决定是否缩短。
