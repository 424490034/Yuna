# 第九期最终轮十路探索：多窗口、输入、主题、事件、远程、导出、Forge、缓存、并发、文件系统

> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 时间：2026-11-23。
> 方式：10 路只读并行；不做修改、不启动应用、不跑压测。
> 口径：`file:line` 为静态定位；毫秒/倍数均为估算，必须由 Wave 0 基线校准。
> 前置：[58-第九期IDE运行效率与时效优化清单](../58-第九期IDE运行效率与时效优化清单.md)、第五~七轮性能证据。

---

## 1. 十路任务与主结论

| 探索线 | 主结论 | 最高优先级 |
|---|---|---|
| 多窗口/标签/工作区 | 每窗整套 store/水合；设置按域广播后每窗再 get；focus 全 tab 对账；布局全量写且同根多窗覆盖 | 单条设置广播、窗口级单例、mtime 对账 |
| 输入/IME/快捷键 | QuickOpen/搜索历史/群聊/审批缺 IME 门；composer 每键全壳重渲染；监听重复注册 | IME 门控、composer 状态下沉、索引化 |
| 主题/CSS/i18n | 双语常驻 826KB、CSS 983KB；12 个 MutationObserver；每帧 getComputedStyle + antd 全量重算 | locale 按需、observer 合并、节流 |
| 事件总线/通知 | 聊天/工具每事件直发；下载每 chunk；LSP/设置全窗口；无 topic 订阅 | topic 路由、合帧、进度节流 |
| 远程/SSH/WSL/容器 | 远程搜索不可用、远程 LSP 无；每命令握手；abort 杀共享连接；写无冲突校验 | 远程搜索单次 exec、超时/取消、原子写 |
| 导出/导入/分享/ACP | .ypack 4-5x 峰值；tar 3-4x；blob 同步；ACP 行缓冲/队列/stdin 无界 | 流式+worker、ACP 背压 |
| Forge/PR/评审 | 列表无缓存、miss 无单飞、detail/comments/diff 多次抓取；8MB diff 不回退 | 流式 diff、worker 解析、单飞快照 |
| 全局缓存 | 有界缓存叠加约 300MiB+，另有会话/统计/符号/线程无界；walk/scan 重复 64MiB | CacheRegistry、封顶无界、合并 walk/scan |
| 全局并发 | 各模块独立配额叠加、无全局预算；队列无界、无优先级、取消不贯穿 | 分层配额、优先级、全局背压 |
| 文件系统/OS | 四套原子写、编辑器直写无重试；词法沙箱不 realpath；watcher 500ms 可饥饿 | 统一 fs 写、realpath、watcher 强制 flush |

---

## 2. 多窗口 / 标签 / 工作区切换

### 2.1 热点

- 新窗：`app:newWindow` `platformYunaShell.ts:110-111` → `open.ts:62-75` → `yunaAppWindow.ts:655-669,607-629,468-592`；建窗同步扫 untitled 载体 `yunaAppWindow.ts:338,530`、`workspaceSnapshotSeed.ts:65-112`；读 electron-store 快照 `workspaceSnapshotStore.ts:69-92`。
- 渲染初始化：`ideEntry.tsx:128` 全量偏好水合 → App；`desktopShellInit.ts:116-123` 固定 4 IPC；每窗整套重做。
- 切工作区：`AppMainWorkspace.tsx:3648-3666`；主进程 `workspaceMountRpc.ts:148-182`；渲染恢复线程后后台 `refreshThreads+loadMessages` `3544-3588`；同时 `workspace:get`、`listRecents`、settings、watchSync、布局落盘/恢复。
- 标签恢复：全量 `JSON.parse`+迁移 `editorLayoutStorage.ts:204-239`；幽灵剪除 O(N²) `AppMainWorkspace.tsx:4918-4919`；逐 tab `fs:readFile` `8100`。
- 重复：preload 每窗 `new Store('Yuna')` `preload.ts:105-107`；settingsWorkspaceStore 非单例 `settingsRpc.ts:71-73`；workspace/chat/snapshot/usage 独立实例。
- 广播：`settings:set` 按域 `settingsRpc.ts:572-588` → 每窗全量 get `AppMainWorkspace.tsx:2997-3015`；plugins/update/git/title 全窗口。
- 写放大：布局 800ms 全量 stringify `AppMainWorkspace.tsx:1925-1936`；切/卸载再写；布局键仅主根+origin，同根多窗覆盖 `editorLayoutStorage.ts:171-174`；终端标签全局单键 500ms 全量写。
- focus：全 tab 对账 `AppMainWorkspace.tsx:5993-6000`；多根 git fetch、websearch 重取、layout heal；8s 轮询无可见性门。

### 2.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 设置 set 合并为一条带域集合+winIds 广播，接收端按版本/patch 应用 | 消 N×15 全量 get | 漏窗/漏外部改 |
| P0 | preload/store 读走主进程单例缓存；布局/终端/MRU 窗口级合并写 | 消重复 IO/覆盖 | 低 |
| P0 | focus 对账改 mtime 增量，不全 tab 读 | 100 tab 100 读→0 | 漏外部改 |
| P1 | MCP/扩展/线程/布局恢复延到可见/首用；布局双键；隐藏窗后台节流 | 冷/热启提升 | 恢复延迟 |
| P2 | per-window settings 投影、布局增量、索引快照落盘 | 中 | 迁移 |

### 2.3 基准

3/10 窗口（同根/异根）：window-visible/first-paint、RSS/handles、settings:get 次数、广播→应用 P95、隐藏窗 CPU。100 标签：恢复 P50/P95、readFile 次数、布局字节、剪枝比较、首次 focus 对账。切工作区：RPC/existsSync 计数、陈旧窗口。

---

## 3. 输入 / IME / 快捷键

### 3.1 热点

- 编辑器：window 捕获 `AppMainWorkspace.tsx:6313,6411` → `editorCommands.ts:344` → 静态表 `291-341` → 分发 `412`；chord 未命中每次 `Object.keys().some` `387`。
- 终端：xterm 自定义键 `terminalHotkeyXtermInstall.ts:34` → matcher `terminalHotkeyMatcher.ts:44`；未命中才 `onData` `ptyTerminalSessionWiring.ts:111`，每键一次 HTTP。
- 聊天：`ChatComposer.tsx:335` → IME 门 `337` → slash/@/URL/历史/Enter；rich onInput 每键同步 `ComposerRichInput.tsx:213`。
- 冲突：全局捕获不查 `defaultPrevented`/焦点，编辑器 `ctrl+w`/`ctrl+1..8`/`alt+1..9` 会抢终端与聊天；`Ctrl+N` 无输入门 `useThreadActions.ts:298`；`Ctrl+Tab` 捕获 `AppMainWorkspace.tsx:8977`。
- 重复注册：`useEditorKeybindings` 内联 api 每次重建监听/约 40 命令闭包 `editorCommands.ts:407-418`；quickSwitch `useEditorTabInteractions.ts:213`；`globalShortcut/index.ts:10,116` Map 只增不清。
- 同步：caret 矩形测量 `useComposerAtMention.ts:393`、`useComposerSlashCommand.ts:207`；终端每键重建热键配置 `terminalHotkeyMatcher.ts:115-157,226-251`。
- IME 缺口：QuickOpen Enter/方向 `quickOpenPalette.tsx:631`、搜索历史 `SearchPanel.tsx:253`、群聊 `MessageInput.tsx:119-130`、审批 `useToolApprovalKeyboard.ts:58-83`、OpenClaw Backspace/方向 `ChatInput.tsx:744-795`、rich keyup `ComposerRichInput.tsx:374-386`。
- 组合期仍触发：每 composition input `setSegments`+overlay `ComposerRichInput.tsx:213-221` → @ 搜索 50ms、slash 过滤、全根重渲染。
- 每键成本：编辑器 `setEditorValue`+`setOpenTabs`+脏 RPC `AppMainWorkspace.tsx:8504-8528`；composer segments 在根 `1332`，每键全壳重渲染 + 全 messages token 估算 `7126-7175`；OpenClaw `scrollHeight` 强制布局 `ChatInput.tsx:342-348,428`。
- 命令面板：`navRows` 每键重算+t() `quickOpenPalette.tsx:342-384`；10k 命令全量 DOM；扩展命令每次重新 RPC `452-472`。

### 3.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | QuickOpen/搜索历史/群聊/审批/OpenClaw 全量补 IME 门 | 修误发送/误打开 | 低 |
| P0 | composer 状态下沉 + 计量防抖/限流 | 去每键全壳渲染/O(历史) | 中 |
| P0 | QuickOpen 小写索引、命令虚拟化/截断、请求取消 | 每键/首开降 | 低 |
| P0 | 终端热键配置按 revision 缓存，无修饰键短路 | 终端回显降 | 低 |
| P1 | 稳定 handler + 单一 window 派发器；键表 Map+冲突检测；扩展命令 TTL | 高 | 中 |
| P2 | 统一命令注册中心、菜单节流、原生 accelerator | 中 | 低 |

### 3.3 基准

100 键×5 轮 P50/P95/longtask；中文 IME composition 序列；10k 命令首开/过滤/DOM/内存；终端回显 P95。目标：每键 P95≤16.7ms、IME≤16.7ms、10k 命令过滤≤50ms、终端≤30ms。

---

## 4. 主题 / CSS / i18n

### 4.1 热点

- 首屏：`ideEntry.tsx:66`→`128` await hydrate→`150` await `initMonacoNls`（先 RPC，再动态 import 1.1MB）→`159` await App→`166` render；主应用 `index.tsx:70-71` 同样等 NLS 后才导入 App。
- 资产：`ide-*.css` 983KB、`App-*.css` 142/66KB、`monaco-*.css` 258KB；i18n chunk 826KB；codicon 149KB、seti 36KB，`font-display:block`，无 preload；Inter 4 权重多子集。
- styled-components v6.4.4 无 babel 插件，className 运行时生成；模块级 styled ~539、全仓 3598、动态 prop 68；无 render 内创建；`createGlobalStyle` 11 处。
- context：`useI18n` 414 处、chromeCore 34、userTheme 22、chromeTheme 10；`chromeCoreSlice` 合并 t/locale/shell。
- 主题切换：`setColorMode` `useAppColorScheme.ts:104-125` → `applyAppearanceSettingsToDom` 逐条写 ~120 CSS 变量 `appearanceSettings.ts:1308-1339`；`withThemeTransitionGuard` 每次写入后 `getComputedStyle` `1293-1306`。
- 全树：`App.tsx:69-88` MutationObserver 监听 `style` → `readAntdThemeConfig`（~20 次 getComputedStyle）→ 新 ThemeConfig → antd cssinjs 全量重算；拖动对比度/字号每帧重建。
- 另有 12 个 `useDomColorScheme` 各建 observer；Monaco/xterm 再切主题；全仓 ~1956 处 `color-mix()`。
- i18n：`createTranslate.ts:2-3` 静态引入 zh 421KB/6175 条与 en 426KB/6177 条，双语常驻；`t` 双查表+正则插值 `:9`；locale 变化 414 消费方重渲染；启动多处 `setLocale` 各配 `settings:get`。

### 4.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 默认语言单包内联，另一语言动态 import；`t` 引用稳定 | 首屏少 ~827KB 解析 | 低 |
| P0 | 去掉 App 对 `style` 的监听；12 个 observer 合并为单一 store | 去每帧全量 antd 重算 | 低 |
| P0 | antd 主题更新节流/仅 token diff | 拖动主题不卡 | 低-中 |
| P1 | 主题变量单一来源、预编译 theme CSS；拆 index.css、削减 color-mix；chromeCore 拆分；启动去重 get | 高 | 中 |
| P2 | 字体 preload、图片懒加载、styled 编译期方案 | 中 | 中 |

### 4.3 基准

冷启 first-paint/first-input（含 i18n/CSS）；主题切换 long task/style/layout/getComputedStyle 次数；语言切换耗时/重渲染组件数；10k 节点主题更新 recalc/frame。现有全部缺基线。

---

## 5. 事件总线 / 通知 / 状态广播

### 5.1 热点

- 业务总线 `createEventBus` 同步派发、环形缓冲 `eventBusCore.ts:86-166`；只服务 trace/usage/活动尾流。
- 跨窗口 `broadcastToYunaWindows` 默认遍历全部 `webContents.send` `yunaAppWindow.ts:862-877`；`broadcastToAllWindows` 含壁纸窗。
- 聊天 `pushIdeChatEvent` 同步三跳：线程订阅→全局观察者→窗口 send `ideChatService.ts:19824-19853`；每事件一次 IPC，无主进程合帧。
- 终端 64KB/setImmediate；DAP 100ms；usage 1s；渲染 rAF；UI 域裁剪。其余无。
- 缺失：chat delta/tool 每事件直发 `14313,19841`；下载每 chunk `downloadServiceStore.ts:136-183`；LSP 每条全窗口 `lspDiagnosticsPush.ts:62-66`；settings 每域一条且每窗重 get。
- 全窗口：DAP 复用聊天通道却全窗口 `dapEventPublisher.ts:119`；LSP/usage/终端 listChanged/settings 全窗口。
- 泄漏：线程总线未随线程回收 `ideChatService.ts:19865-19874`；审批 subscribe 每次追加 once `manager.ts:125-138`；`EventBus` 记录 `shift()` O(n) `107`。
- 顺序：`pushIdeChatEvent` 先线程/观察者后窗口，观察者慢会推迟窗口。

### 5.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 广播中心 topic→winId 订阅表，按订阅发送 | 10 窗扇出降一个量级 | 订阅生命周期 |
| P0 | 聊天/工具同帧 delta+tool 合并一次 send，终态立即 | IPC 降数量级 | 顺序/终态 |
| P0 | 下载进度 100-250ms 节流+增量补丁 | IPC/UI 降 | 平滑度 |
| P1 | 设置广播带域集合+版本；EventBus 预览惰性/采样；线程总线清理；审批幂等 | 高 | 中 |
| P2 | 增量快照/背压；terminal listChanged/aria2 diff | 中 | 迁移 |

### 5.3 基准

1000 事件/s 单窗/10 窗：主进程 delay、send 次数、丢失率、renderer longtask；10 窗 settings 写；50 任务下载风暴；10MB 终端；100/1000 任务结算。

---

## 6. 远程 / SSH / WSL / 容器

### 6.1 热点

- 远程“打开工作区”无 UI 入口；仅 `ssh://` AI 文件、终端 SFTP、SSH 终端。
- 读：解析 Profile→`withSshUrlConnection`→stat（1 RTT）→download 到临时→本地 read `ideSshUrlCore.ts:317-368`；复用 3-4 RTT，新建 +TCP/KEX/认证 4-6 RTT。
- 写：本地临时→upload，无 stat/mtime/rename `ideSshUrlCore.ts:399-417`；远端编辑下载后本地 watch，700ms 回传覆盖 `terminalSftpService.ts:405-457`。
- 搜索：SSH handler 未实现，回落本地管道 `ideNativeTools.ts:754-797`→远程搜索实际不可用。
- LSP：全部本地 `file://` 与本地 spawn `lspInitialize.ts:114`，无远程 LSP。
- 终端：每次本地 pty 跑 `ssh ... sh -lc` `terminalProfileStore.ts:381-417,605-639`；无命令协议复用。
- 连接：`ssh://` 按 Profile 池化/单飞/5min 空闲 `ideSshUrlConnectionCore.ts:27,150-240`；但一个 Profile 共用一个 SFTP client；任一 abort 强关共享连接 `225-241`。
- 终端默认无复用，仅显式 ControlMaster；Windows 禁用；SFTP 池同目标 4/10min；每次建连同步读 `~/.ssh/config` 与私钥；密码每次读盘解密。
- 无文件/目录缓存；10MiB 限制 1MiB；10k 目录一次 list 无分页；SFTP 面板串行上传/下载；断线不重放；终端 keepalive=0。

### 6.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 远程搜索单条 `rg/find` exec 或实现 `enumerate` | 10k 目录从不可用/千秒→一次 RTT | 远端无 rg/转义 |
| P0 | 每操作 15-30s 超时+可取消 channel，abort 不杀共享连接 | 防挂死/连带中断 | 取消隔离 |
| P0 | 写前远端 mtime/size 校验 + temp+rename + 冲突提示 | 防覆盖 | 兼容远端 FS |
| P0 | Unix 默认 ControlMaster 复用 | 每命令省 2-4 RTT+认证 | socket 权限 |
| P1 | stat+read 合并、目录批量 stat、fastGet、config/私钥 mtime 缓存 | 高 | 中 |
| P1 | 流式传输/压缩、快照带入 sshAlgorithms、重连状态机 | 高 | 中 |
| P2 | 统一连接池、目录限流、WSL/容器抽象 | 中 | 大 |

### 6.3 基准

100/300ms RTT 下读 10KB、写 1MiB、读 10MB、列 10k 目录、远程搜索 10k、断线、远程 LSP 首诊断。

---

## 7. 会话导出 / 导入 / 分享 / ACP

### 7.1 热点

- `.ypack`：`sessionPackRpc.ts:45`→全量 entries `sessionPackStorage.ts:78`→投影 `sessionPackCore.ts:32`→`JSON.stringify+base64url+sha256` `sessionPackSealCore.ts:54-71`→直写 `sessionPackStorage.ts:119`；导入反向、全量重写 `99`、`sessionJsonlCore.ts:169`。
- tar：staging 复制附件/扫 blob `sessionPackArchiveCore.ts:111-150`，临时 tar+rename；解包 list/extract/逐 blob 校验 `ReadCore.ts:204-239,178-196`；会话最后写。
- 外部会话：32MiB 整读 `foreignSessionImportService.ts:52-94`，整写；列表只读 64KiB 前缀。
- `/export`：全量 `readSnapshot` `chatRpc.ts:7496-7510`；md/json 全量串；html 流写后整读回验；/share 20k，加密包，gist 整包一次 JSON body 15s。
- 峰值：.ypack 4-5x（上限 8MiB）；tar 无总量，磁盘 3-4x，每 blob 打包/校验/恢复各整读；blob 同步 `blobRegistryCore.ts:149-181,216-225`；tar/sha 主进程无 worker；1GB 附件连续阻塞。
- ACP：`lineBuffer +=` 无上限 `connection.ts:387-399`；正文逐 delta 累加 `service.ts:607-626`；每 update 即广播；队列无上限 `926-931`；stdin 不查 drain；stdout 不 pause。
- 取消：cancel 后 3s kill `service.ts:1000-1031`；看门狗 120s/300s。
- 导入：.ypack 三段精确/版本严格相等/无迁移；线程冲突后缀 100；直接覆写非 temp+rename；tar 会话最后写但附件/blob 部分落盘不回滚；foreign 不去重；分享触网前复核 checksum。

### 7.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 归档流式化 + worker 压缩/摘要；blob 异步流读 | 消整读/主进程阻塞 | 格式兼容/回滚 |
| P0 | ACP stdout pause/stdin drain/队列上限/8-16ms update 合帧 | 防内存涨/UI 卡 | 顺序/seq |
| P1 | 流式 md/json/html 导出；增量导入 v2；分块上传；ACP 复用 | 高 | 中 |
| P2 | 导入去重/staging 提交回滚、ACP 预热池、事件订阅裁剪 | 中 | 旧数据 |

### 7.3 基准

100MB 会话导出入/RSS/delay/临时盘；1GB 附件；1000 消息；ACP 冷启/首 update/5k 帧/stop/3 并发。目标：峰值≤2.5x、主进程 p95<50ms、ACP 冷启≤3s、首 update≤1.5s、delta<16ms、stop≤200ms。

---

## 8. Forge / PR / 代码评审

### 8.1 热点

- PR 列表 `gh issue|pr list --json` 恒实时无缓存 `ideIssuePrUrlCore.ts:682-698,12`；详情 `727-756` 每 miss `gh view --json`；评论另 REST 分页 `742-749`；diff `gh pr diff` 缓存 `800-840`，8MB/3000 文件/100 页上限 `37-40,104-110`；checks 仅 MCP，不进 pr:// 详情。
- 缓存 TTL 300s/7d，diff 后台刷新去重，SQLite 同步读写 `ideForgeCacheCore.ts:144-147,526-588`；失效 bash 写命令/push。
- 评审 `/review` → PR clone/checkout `reviewCheckoutService.ts:135-137`，diff 冻结 `reviewDiffCollectService.ts:202-237`，并行分片 `codeReviewService.ts:160-192`。
- miss 无单飞：并发读同一 PR 重复 spawn；仅后台刷新去重。
- 协议混用 gh GraphQL 与 REST，无批量 GraphQL/ETag；无 429/403/Retry-After/退避。
- `gh pr diff` maxBuffer 8MB 超限报错不匹配 `isPrDiffTooLargeError` → 不回退文件级 `954-961`。
- 评论最多 100 页×100，串行 spawn 最多 100 次。
- 全部主进程：JSON.parse、8MB split、rendered 再 stringify 同步写 SQLite、代次双写；无 worker。
- 认证复用 gh/glab；GitHub 无 host 信任门；无代理注入；重试仅两处。

### 8.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | diff 流式落临时文件/64MB 缓冲，超限纳入文件级回退 | 10k 文件 PR 可用 | 内存/磁盘 |
| P0 | diff 解析+SQLite 写移 worker；缓存只存切片索引 | 主进程不卡 | 序列化/一致性 |
| P0 | 同一 PR detail/comments/diff/checks 按 head SHA 一次快照+单飞 | 4→1 抓取 | 陈旧 |
| P1 | 批量 GraphQL、评论分页、miss 单飞、列表短 TTL、forgeCache 配置接线 | 高 | 中 |
| P2 | ETag/条件请求、GitHub host 信任门、代次 GC、埋点 | 中 | 低 |

### 8.3 基准

100 PR 列表；10k 文件 diff 字节/解析/SQLite/回退；1000 评论；REST/GraphQL 限流；200ms/1s RTT；10 并发同 PR 去重；冷/热缓存；event-loop delay。

---

## 9. 全局缓存治理

### 9.1 热点

- 有界：fsScan 64MiB/16/1s、walk 64MiB/16/30s、readFile 16+8MiB/512、tokenizer 512、parse 12槽/4MiB、toolDef 64、音频 96MiB、产物 64MiB/256/24h、TraceSpan 50k。
- 无界：`sessionEntriesCache`（100MB 会话≈350-500MB/线程）、statsQuery Map、symbolIndex 按 root、chatLatencyTraceStore 按线程、SharedCache 实例表、gitProbeCache、keyRotatorCache、attachmentTextExtraction。
- 重复：fsScan 与 walk 实现几乎相同、各 64MiB，同树可占 128MiB；另有 workspaceContext scan 缓存与两套 watcher。
- 键不稳：walk 不含 gitignore 内容/mtime/realpath/盘符大小写；fsScan 只布尔；readFile 仅 mtime+size；toolDef fingerprint 变化旧槽滞留；插件键缺 mtime。
- 失效遗漏：sessionEntries 外部 JSONL 变更永久陈旧；statsQuery 仅 clear；SharedCache persistent 未接线；MCP toolDef 30d 仅配置哈希；gitProbe 写后 5s 陈旧；watcher 丢路径整根失效。
- 内存：各缓存上限叠加约 316MiB，另加无界；无全局预算/heap 水位；淘汰 `FsScanCache.#evictExpired` 全表、`#evictOverflow` 全表求和排序，10k 条目 lookup O(n)。
- 跨进程：主进程单写但 renderer 另存；worker/daemon 独立堆；chat/usage/plugin/snapshot/settings 整根读改写，最后写覆盖；`readIdeSettingsFromDisk` 绕过 store 缓存。

### 9.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | CacheRegistry 统一 name/key/policy/invalidate/metrics + 全局字节/条目预算 | 消 300MiB+ 叠加/无界 | 改造面广 |
| P0 | 封顶 sessionEntries/statsQuery/symbol roots/recentByThread | 防泄漏 | 低 |
| P0 | SharedCache 持久化接线或删 false 语义；walk/scan 键补 gitignore/realpath/大小写并合并 | 修陈旧/去 64MiB | 中 |
| P1 | LRU O(1) 淘汰；mtime/内容版本键；写后失效总线；索引快照落盘 | 高 | 中 |
| P2 | daemon/worker 共享只读缓存或明确契约；缓存命中率进 trace | 中 | 中 |

### 9.3 基准

10k 条目 lookup/store/evict/RSS；100MB 缓存超预算；写后失效<500ms；跨进程命中；双窗口并发写无丢更新。

---

## 10. 全局并发 / 调度 / 背压

### 10.1 热点

- 独立配额：工具 shared 10/exclusive 全串行、推测 2、ToolExec worker 无显式上限、LSP 无全局 server 上限、遍历 4/16、下载 3、知识 3+重建 3、子代理 4、后台 15、Web 搜索 6、页面渲染 1、浏览器 10、终端无上限、rg 每请求独立、Git 每 root 1、Provider 账户池。
- 无全局上限，突发叠加；无 CPU/IO/网络总预算；无 event-loop 看门狗；UV 线程池默认 4 不可感知。
- 队头：后台投递全局单消费者；工具 exclusive 阻塞同 toolset 只读；Git 同 root 句柄覆盖。
- 饿死：全 FIFO 无优先级；连续 exclusive 可插队；长 rg/索引/大 diff 抢交互。
- 无界队列：slotWaiters、pendingDeliveries、followUpQueue、子代理任务、knowledge_jobs、下载 waiting。
- 重试风暴：知识 2^n×3、投递 100×30s、下载 5 次、镜像轮换；仅 MCP 有 storm guard。
- 取消不贯穿：LSP 补全无 token、IDE execute 无统一 60s、终端无写背压、tunnel sendRaw 无线压。

### 10.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 统一并发治理器，interactive/background 分层令牌，包住 rg/Git/遍历/下载/LSP | 消总超载 | 误伤吞吐，需开关 |
| P1 | 优先级（cancel>结果投递>交互>后台）+ CancellationToken 全链 + 队列有界 | 消队头/饿死 | 恰好一次 |
| P1 | 基于 event-loop delay/heap 自适应降载 + 统一重试预算 | 稳定 | 中 |
| P2 | 各池深度/等待 P95/在飞数指标与降级 | 可观测 | 低 |

### 10.3 基准

100 并发混合（搜索+LSP+Git+下载+子代理）：墙钟、rg 进程峰值、Git spawn、UV 线程池、event-loop delay、队列深度/最长等待、内存句柄；>5min 长任务对交互 P95；取消延迟/残留进程。

---

## 11. 文件系统 / OS 集成层

### 11.1 热点

- 读：`workspaceFsTextRpc.ts:23`→`resolveChannelTarget` `workspaceRpcShared.ts:129`→词法 `resolveInRoot` `workspacePath.ts:15`→2MB stat/read `46,51`→二进制嗅探→decode；目录 `workspaceFsReadRpc.ts:38`。
- 写/改名/删：沙箱/只读门禁 `workspaceFsWriteRpc.ts:48-61`→mkdir+write `65,82`→LSP；rename/remove `153/201`；move EXDEV cp+rm `workspaceEntryRpc.ts:177,184-185`。
- 绕过原子写：编辑器保存直写 `workspaceFsWriteRpc.ts:82`；会话 `sessionJsonlCore.ts:187`；日志 `daemonLogStore.ts:47,64`；命令 spill `commandOutputSpill.ts:112`；下载 rename `downloadFile.ts:165`；MemoryService/Knowledge/BrowserProxy 直写。
- 四套原子写：`core/atomicFile.ts`、`settingsScopedAtomicFile.ts:51-88`、`textEncoding.ts:342-381`、`MemoryService.ts:147`；后两者无 rename 重试、全部无 fsync。
- 路径：`resolveInRoot` 纯词法不 realpath，junction 可逃逸；`ext` 外路径绕过沙箱；rename 只查分隔符，未复用 `validateEntryName`；`workspaceEntryRpc.ts:84/137` 已复用，入口不一致。
- Windows：仅 EPERM/EACCES/EEXIST 重试，EBUSY/ENOTEMPTY/EMFILE/ENOSPC 未分类；`settingsScopedAtomicFile` 先 rename 旧为 bak 有目标短暂缺失窗口；长路径仅 local:// 退短根，其他无 `\\?\`；junction 遍历跳过；缓存键未折叠大小写；无 UNC/SMB 专项。
- Watcher：每根 1 个递归 `fs.watch` `workspaceFsWatcher.ts:93`；LSP 另一套 4096 目录；工作区 500ms 每次重置无上限，长构建可饥饿；出错即关闭等 watchSync；LSP `filename=null` 丢弃；ENOSPC/EMFILE 仅 LSP 重试。
- 编码：每次读 BOM/UTF-16/严格 UTF-8/最多 12 候选全量解码打分 `textEncoding.ts:194-259`；写前再整读嗅探 `workspaceFsWriteRpc.ts:70-77`；编辑链每轮再读+两次原子写；预览先整读再截断；权限仅受限目录 realpath 校验，工作区写无 access 探测。

### 11.2 优先项

| 级别 | 改动 | 收益 | 风险 |
|---|---|---|---|
| P0 | 统一 fs 写层：IDE 写/下载/会话/日志接 atomicFile，补 EBUSY/ENOTEMPTY/ENOSPC+杀软退避 | 消半写/保存失败 | 同步 ≤20ms |
| P0 | `resolveInRoot` 加 realpath/UNC/大小写规范化，统一 rename 校验 | 堵 junction 逃逸 | 合法外链白名单 |
| P0 | watcher 最大等待（1s 强制 flush）+错误重建；合并工作区/LSP 同根 | 防饥饿/丢失 | 刷新频率 |
| P1 | 单一 canonical path 模块；缓存键折叠大小写；编码缓存 mtime+size；预览流式；错误码统一 | 高 | 中 |
| P2 | 网络盘降级、`\\?\` 长路径、fsync 可选 | 中 | 平台测试 |

### 11.3 基准

10k/100k 文件 walk/readdir/stat/quickOpen；>260 字符路径/junction/UNC/大小写；SMB 10k walk/1k 写/watcher；杀软锁 rename 成功率/重试；16 并发同文件写；编码矩阵 1/10/100MB×UTF8/GBK/UTF16/BOM/CRLF；写后陈旧<500ms。

---

## 12. 横切结论

1. **多窗口**：最大问题是每窗整套 store/水合与设置广播后再次 get；同根多窗布局互相覆盖。
2. **输入**：最大问题是 IME 门缺失导致误操作，composer 每键全壳重渲染。
3. **主题/i18n**：最大问题是 826KB 双语常驻、983KB CSS、12 个 observer 与每帧 getComputedStyle。
4. **事件**：最大问题是 chat/tool 每事件直发与全窗口广播，无 topic 路由。
5. **远程**：最大问题是远程搜索不可用、无远程 LSP、每命令握手与共享连接被 abort 连带关闭。
6. **导出/ACP**：最大问题是整包多份内存与 ACP 无界缓冲/队列。
7. **Forge**：最大问题是每次现拉、无单飞、8MB diff 不回退、主进程同步解析。
8. **缓存**：最大问题是 300MiB+ 叠加与无界项，无全局预算。
9. **并发**：最大问题是各模块独立配额叠加，无全局背压与优先级。
10. **文件系统**：最大问题是四套原子写、词法沙箱、watcher 饥饿与编码重复扫描。

## 13. 停止扫描结论

- 本轮后停止新增功能模块扫描；后续只做 Wave 0 基线、P0 实施与验收。
- 未覆盖的只剩低频/平台特定项：WSL/容器工作区 UI、远程 LSP、协作/多人、企业策略、自动研究；不纳入本轮继续扫描。
- 所有毫秒/倍数均为静态估算；未跑真实基准，不得回填。
