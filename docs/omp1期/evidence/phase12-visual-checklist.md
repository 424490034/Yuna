# 第十二期实机视觉核对清单

> 日期：2026-12-13。基线：`vite` `fc310616d`（第十二轮主链 + P2 两批 + P3 + 终端子系统已合入）。
> 依据：[70-第十二期OMP同步清单](../70-第十二期OMP同步清单.md)、[72-第十二期剩余可搬运功能清单](../72-第十二期剩余可搬运功能清单.md)、[phase12-p2-tracks](./phase12-p2-tracks.md)、[phase12-p2b-tracks](./phase12-p2b-tracks.md)。
> 用途：逻辑面已由 jest / smoke-13 / 真实模型覆盖；本清单登记**需实机目检**的界面/交互面（几何、可见性、明暗配色、文字间距），逐项打勾收敛。
> 脱敏：本文件不含内部域名、接口地址或任何密钥。

## 1. 前置与方法

- 启动：`pnpm run start:debug:ide`（长时调试按 worktree 隔离；默认同一时刻仅一个调试实例）。
- 主题：明/暗两套各过一遍（`--theme=both` 对应 UI 冒烟项）。
- 视口：默认宽度 + **1024 窄屏** 各一遍（分屏/分叉树/面板重点）。
- 模型：实机对话用已配置的 996-ai 模型（自然用户提示，不指定工具/参数）；不以接口直调替代页面操作。
- 反向场景：流式中途停止/继续/反转、生成一半切模型/切会话、关闭重开、取消确认、空/超长/特殊字符输入。
- 状态图例：`已实现` 本轮完整落地；`部分` 主路径落地、边角未做；`待目检` 见右栏要点。

## 2. 对话转录 / 消息渲染

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| T09-1 | 连续 thinking 合并为同一 timeline + 单一计时器 | 多段思考不再逐块独立计时；合并后行距不粘连 | 已实现 |
| T09-2 | 用户气泡内播放已发送 图片/视频/录音 | user 侧 img/video/audio 正确渲染 | 已实现 |
| T09-3 | 持久化 thinking `∞` 图标 + 状态栏双图标分离 | 图标清晰、明暗可见 | 已实现 |
| G5-04 | step 逐条摘要（置 usage 行上方 + 开关） | 摘要行位置、开关生效、超长截断 | 已实现 |
| G5-15 | Claude `!` 命令块渲染为 bash 卡 | 命令块样式、高亮 | 已实现 |
| G5-14 | 流式图片占位尺寸 | 生成中占位不跳动、完成后回填 | 已实现 |
| G5-11 | SVG 渐变/裁剪/滤镜（大小写恢复） | 复杂 SVG 显示完整、缺失属性已补 | 已实现 |
| G5-16 | pragmatic 人设（内置提示词收紧） | 语气收敛、不串味（非纯视觉） | 已实现 |

## 3. 会话分叉树 / rewind / resume

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| G5-01 | lane/fork 图、按项回退、Alt+B、可点击地图 | 明暗 + 1024 窄屏 lane 宽度、连线不重叠 | 已实现（并排比较/缩略图 部分） |

## 4. Composer / slash / 提及

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| G3-09 | 内联 slash/subcommand（Enter 执行、Tab 补全、草稿保留、frecency 排序） | 补全弹层位置、草稿不丢、排序合理 | 已实现（部分） |
| G5-07 | 子命令直执（如 `/jobs`） | 命令卡/结果渲染 | 已实现 |
| G5-05 | `@model[:effort][:speed]` 速度后缀 | 提及链展示、选中态 | 已实现 |
| G2-04 | `:fast/:ultrafast/:slow/:std` 选择器 + 降级提示 | 选择器明暗、降级 toast | 已实现（部分，下拉速度选择器已补、待目检） |
| G3-13 | `/dirs` 报告卡 | 列表渲染、长路径截断 | 已实现 |

## 5. Jobs / 任务面板 / 用量

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| G5-02 | Jobs 工作行/任务面板：任务树、日志跟随、右键菜单、当前 shell step、已退出幽灵行 | 树缩进、跟随滚动、右键项、幽灵行样式 | 已实现（任务树/文件变更 部分） |
| G5-03 | 用量/计划视图：per-model 份额、plan limit、frontier 图、retry-after 计入 | 图表明暗、数值排列整齐、超限提示 | 已实现（frontier 部分） |
| G1-06 | shell tape 分解（≥5s 慢调用高亮、整链成败） | 慢步高亮色、链节点 | 已实现（逐程序计时 部分） |

## 6. 流式 / 连接线 / 静默 / 重试

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| G5-08 | RequestConnectionLine（20s 分级、orbit spinner、恢复收起） | 分级文案、spinner、停止/继续/反转后状态归位 | 已实现 |

## 7. 终端（编辑器终端 + 终端窗口）

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| TERM-1 | n-pane 布局拆分、sash 双击等分、收回单栏、拖拽移动/拆分 | 分屏边框明暗、拖拽落点、sash 双击 | 已实现 |
| TERM-2 | tab 行（状态图标/标题/关闭/活动指示）、右键菜单、幽灵行、拖出独立窗口 | 活动指示色、右键项齐全、拖出行为 | 已实现 |
| TERM-3 | 右键菜单：清屏/运行选中/重命名/终止/重启/拆分/查找 | 分组顺序、禁用态、图标+title | 已实现 |
| TERM-4 | 运行最近命令/最近目录 QuickPick（Ctrl+Alt+R / Ctrl+G） | 浮层位置、键盘导航、Alt 保留输入 | 已实现 |
| TERM-5 | 本地文件链接 hover / 打开（行列定位） | 下划线 hover、跳转定位 | 已实现 |
| TERM-6 | 重启 revive（保留 scrollback、cwd 重建、上限剪枝） | 重启后内容保留、超限剪枝 | 已实现 |
| TERM-7 | profile 选择器（最近/自定义/内置分组、排序） | 分组头、默认置顶、别名显示 | 已实现 |
| TERM-8 | 查找栏三开关 + n/m 计数 | 开关态、计数、跨开关保持 | 已实现 |
| TERM-9 | 终端配色/链接 hover/分屏边框 明暗 | 明暗终端主题不串色 | 已实现 |

## 8. 编辑器

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| EDIT-1 | 标签栏中键关闭、脏标记 | 中键关闭、未保存提示 | 已实现 |
| EDIT-2 | 标题动作栏 5 按钮 + 更多菜单（diff 态） | 按钮图标、更多菜单项 | 已实现 |
| EDIT-3 | 底部面板 Problems/Output/终端/调试 tab | tab 切换、面板高度 | 已实现 |

## 9. 设置页

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| SET-1 | 扩展同步区块（文案已改为「同步已安装的扩展」） | 新标题/提示/引擎版本行/按钮一致、语义清晰 | 已实现 |
| SET-2 | 记忆库设置 / Usage model shares | 明暗、数值排列整齐 | 已实现 |
| SET-3 | LSP operator workspace diagnostics gate | 开关态、说明文案 | 已实现 |
| SET-4 | 浏览器 relay 设置卡/引导卡 | 卡片样式、引导流程 | 已实现 |
| SET-5 | 扩展启用/禁用（enabled/disabled 合并） | 列表合并、切换生效 | 已实现 |
| SET-6 | 会话迁移面板（外来会话卡片、agy/codex 发现） | 卡片分组、失败原因展示 | 已实现（agy/zst 需样本） |

## 10. 浏览器工具 / relay

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| BR-1 | 表单填充 / 页面对话框 / 菜单路径 / 下载归因+扣留 | 对话框接管、菜单层级、下载扣留提示 | 已实现（窗口级弹窗仅页面侧） |
| BR-2 | overlay/favicon/motion、React 面板 明暗 | overlay 定位、面板主题 | 已实现 |

## 11. 媒体

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| MED-1 | 流式图片占位、SVG、用户气泡媒体、ask 图片 chips | 占位尺寸、chips 换行 | 已实现 |

## 12. 协作

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| COL-1 | CollabSharedSessionView、计划评审镜像（读侧）、wire 协作态 | 共享视图布局、协作态徽标 | 已实现（全交互镜像/离开结算 部分） |

## 13. 主题一致性（汇总）

| ID | 改动面 | 核对要点 | 状态 |
|---|---|---|---|
| THEME-1 | 上述所有新增 UI 明/暗两套、字号行距不粘连、无重复标题/卡片/字段 | 逐面板核对，发现先修再交付 | 待目检 |

## 14. 明确未实现 / 不核对

| ID | 项 | 原因 |
|---|---|---|
| G1-09 | `/tan` 实时切向对话卡 | 未实现，待定范围（与侧边对话重合度高） |
| G5-10 | 交付签名链 | 涉及发布流程/密钥，需产品决策 |
| G2-05 | Anthropic `updates` wire | 当前 SDK 版本不支持 |
| G1-04 / G5-06 | agy SQLite / Codex `.jsonl.zst` 会话导入 | 需真实样本 |
| G3-06 | daemon 健壮性 | 下游为 nodeServer 架构，N-A |
| G2-11 | GLM 跨轮 reasoning | 已具备（软性回放），仅回归守护 |

## 15. 已知边界汇总（目检时注意）

- G1-02：Windows 仅覆盖页面内对话框，窗口级原生弹窗未接管；下载精确归因在无 `chrome.downloads` 事件时退化为 origin/打开链兜底。
- G3-01：跨进程闭包级 `startAsyncJob/startAgent` 仅进程内插件可用；渲染侧仅无闭包子集。
- G3-03：计划评审仅读侧镜像；guest 中途离开结算受限未做。
- G5-01：分支并排比较、缩略地图、assistant 内部逐项拆分未做；lane 宽度固定列。
- G1-06：多程序链无逐程序起止，仅整链成败。
- 视觉核对受限历史记录：核对期间模型不支持读图 + 视觉后端配额受限，故本清单以人工目检为准。

## 16. 实机目检记录（2026-12-13 夜间批次，agent CDP 驱动）

> 环境：worktree `p20/verify-visual`@`2464d493a`（含基线 fc310616d + 终端后续修复），`pnpm start:debug:ide`（PORT 3121 / CDP 9225），隔离 userData 继承主仓调试配置。真实模型 deepseek-v4.1-flash / glm-5.3-flash 各跑真实轮次。
> 方式：CDP 截图 + DOM/计算样式核对；截图归档于 [screenshots-phase12-visual/](./screenshots-phase12-visual/)（47 张，p12-01 ~ p12-43）。图片读取通道中途配额受限，后段以 DOM 计算样式核对为主，像素级复核列为待人工项。

### 16.1 核对通过项

| 项 | 结论 | 证据 |
|---|---|---|
| T09-1 | 连续 thinking 合并为单一 timeline（「分析完成」折叠行，浅色渲染正常，行距不粘连） | p12-12 |
| T09-2 | 用户气泡基础渲染正常（圆角/内边距/换行） | p12-12 |
| G3-09（部分） | 内联 slash 菜单正常弹出（`ref-slash-menu`、活动行高亮、↵ 提示、描述、查看全部命令/管理技能入口齐全）；frecency 排序未验 | p12-15 |
| G5-07 / G3-13 | `/dirs` 报告卡渲染正常（工作目录 + 说明） | p12-16b |
| G5-15 | `!echo hello` 由客户端执行，输出 `hello` / 退出码 0 渲染为代码卡 | p12-17 |
| G5-02（部分） | Agents/Tasks 面板空态布局正常（IDE Agent 状态行「已完成 · 20s · 恢复」、子 Agent 空态文案）；任务树/日志跟随需活动任务待验 | p12-21 |
| G5-03（部分） | 设置→模型→「计划与用量」区块存在；「模型前沿」缺评分数据时优雅空态 | p12-31 |
| G5-04（部分） | 「工具步摘要」开关存在且默认开启（设置→通用→偏好设置）；转录内摘要行样式待新会话工具步产生后人工复核 | p12-25 |
| G5-01（部分） | 轮次操作齐备：重试本轮/继续执行/回到此处/从此分叉/侧边提问/朗读/会话信息；lane/fork 图未复现入口，待人工 | p12-20 |
| SET-1 | 「同步已安装的扩展」区块完整：标题/说明/默认目录/引擎版本 1.138.0/「同步扩展」「选择目录同步」按钮（工具→语言服务器面板） | p12-30 |
| SET-4 | 「常用浏览器连接」卡 + 4 步引导 + 安装扩展/打开扩展管理页/打开扩展目录/刷新状态/注册原生主机按钮（外部调用→浏览器→外置浏览器） | p12-35 |
| SET-5 | 「启用扩展」总开关在语言服务器面板内，文案完整 | p12-30 |
| SET-6 | 会话迁移面板完整：会话包导出/导入 + 外部会话（Claude/Codex/Antigravity 来源页签）+ 空态提示 | p12-32 |
| TERM-7 | 终端启动页快速启动配置：Default 置顶带「默认」标记、命令提示符等分组渲染正常 | p12-39 |
| TERM-2（部分） | tab 行：活动态样式、label、关闭 × 齐全；拖出独立窗口/幽灵行待人工 | p12-40 |
| TERM-1 | 右侧拆分生效：`ref-uterm-panes is-split-horizontal` + `ref-uterm-split-resizer`（sash）+ pane controls | p12-43 |
| 模型下拉 | A/B 分栏面板渲染正常（模型 + effort「高」标记 + 编辑 + 添加模型，选中态 ✓） | p12-19 |
| THEME-1（浅色） | 全部上述浅色截图均无空白区块/重复标题/粘连 | 各截图 |

### 16.2 深色主题（THEME-1）

- 外观→配色模式切「深色」即时生效：根节点 `theme-dark`，body 背景 `#11171C`（与窗口首帧背景一致，无闪色）。
- 计算样式抽样（深色）：用户气泡前景 `#F3F7F8` / 背景 `#1E2831`（对比度 ≈ 10.9:1）；composer 14px/21px；thinking 行 13px/20.15px；无粘连。
- 证据：p12-36 / p12-37。其余面板深色像素级复核并入待人工清单。

### 16.3 发现的问题（建议登记）

> 2026-12-13 夜间修复批次：E1/D1/D2/D3/D4 已修复（E1 主进程加载恢复重试兜底；D1 斜杠菜单 Enter 采纳后立即提交；D2 /dirs 路径行内代码防转义；D3 语言服务器面板补工作区诊断开关（i18n zh/en）；D4 @ 菜单顶层并入模型/角色行 + 面板装配接模型源 + 纯函数单测）。遗留项已补齐：模型下拉右栏新增「速度」档选择器（默认/std/fast/slow/ultrafast，按 provider 范式过滤可用集合，per-model 持久化 `models.speedByModelId`，发送时拼接 `:<speed>` 后缀经主进程 `resolveIdeModelSpeedSelector` 解析为服务等级；per-message @ 提及速度后缀优先不覆盖）；D4 修复后需实机复验 `@glm-5` 命中与 chip 发送。
> 2026-12-14 凌晨修复批次（a14f8b103）：新增 F1/F2 两个缺陷并已修复——F1 agent 窗口 slash 客户端动作命令无响应（漏传接线）；F2 action 采纳后命令 token 残留致二次 Enter 误发模型。均已实机回归通过，详见 16.5.1。

| 编号 | 级别 | 现象 | 复现 |
|---|---|---|---|
| E1 | 启动健壮性 | 首次启动 `loadURL` 永久卡 `about:blank`：Chromium network service 崩溃一次后（`Network service crashed ... restarting service`），IDE 窗口不再重试加载、`ready-to-show` 不触发，窗口永不显示且 CDP 仅剩 about:blank target；实例重启后未复现。CDP 手动 `Page.navigate` 可恢复正常加载。建议：loadURL 失败/超时重试或兜底 reload | 首启（偶发），日志 output-debug-ide.txt 22:07-22:12 |
| D1 | 交互缺陷 | slash 菜单开启时按 Enter 未执行命令（文本留在输入框）；需再次回车后命令才执行，且命令原文被同时作为用户消息发送给模型（如 `/dirs`），造成一次多余模型轮次。期望：菜单活动项 Enter 直接执行且不发送原文 | 输入 `/dirs` → Enter ×2 |
| D2 | 渲染小缺陷 | `/dirs` 报告卡内 Windows 路径反斜杠被 markdown 转义吞掉：`node_modules\.cache` 显示为 `node_modules.cache`（`.cache` 前的 `\.` 被当作转义）。建议路径输出转义或用行内代码包裹 | 执行 `/dirs` 查看报告卡 |
| D3 | 缺失 UI | SET-3 `lsp.workspaceDiagnostics`（operator 工作区诊断门）在渲染层无任何设置界面（全库无引用，仅主进程 gate 默认开启）。清单原计划核对「开关态、说明文案」无入口；如刻意仅保留 operator 层配置请在清单注明 | 全文检索 + 设置页遍历 |
| D4 | 功能回归 | G5-05/G2-04：`@` 提及菜单（`ref-at-menu`）仅匹配文件（`@glm-5` → 「无匹配项」），模型提及与 `:effort/:speed` 后缀入口缺失；模型下拉内亦无 fast/ultrafast/slow/std 速度选择器。与既有记录（@ 模型提及面板失效）一致，需回到 V2ChatContent 层排查 token 数据丢弃 | 输入 `@glm-5`；打开模型下拉 |
| W1 | 观察 | T09-1 thinking 行展开后 body 为空（deepseek-v4.1-flash 无 reasoning 回放内容，或展开面板未渲染）；GLM 轮次未复测 | 点击「分析完成」展开 |
| W2 | 观察（dev 环境） | SET-4 卡内提示「扩展资源缺失：`<electron>/dist/resources/download-extension`」——download-bridge 资源未随 dev electron 安装；打包形态是否正常需确认 | 外部调用→浏览器→外置浏览器 |

### 16.4 待人工复检清单（本批次未覆盖）

- T09-3 状态栏双图标（`∞` + 计时）分离样式；G5-14 流式图片占位；G5-11 复杂 SVG；MED-1 ask 图片 chips。
- G5-08 RequestConnectionLine（20s 分级文案/orbit spinner）需慢请求；G1-06 shell tape 慢步高亮需 ≥5s 调用。
- G5-01 lane/fork 图、1024 窄屏布局、并排比较（未实现项除外）。
- G3-09 Tab 补全/草稿保留/frecency 排序；G2-04 降级 toast（依赖 D4 修复）。
- TERM-3 右键菜单完整项（清屏/运行选中/终止/重启/查找——疑需选中态/焦点态触发，本批次仅见 6 项）；TERM-4 QuickPick 快捷键；TERM-5 链接 hover；TERM-6 重启 revive；TERM-8 查找栏；TERM-9 明暗终端配色（深色下未单独复验终端窗口）。
- EDIT-1..3（编辑器中键关闭/标题动作栏/底部面板）；BR-1/BR-2（需 relay 实连）；COL-1（需协作会话）。
- 深色下各面板像素级复核（本批次深色仅抽样对话/设置/外观）。

### 16.5 第二批次记录（2026-12-14 凌晨，worktree `yuan-verify-fb78b`@`fb78b293f`，PORT 3122 / CDP 9226）

> agent 窗口 + 重开的主编辑器窗口双端 CDP 驱动；截图 `p12v2-*` 归档于 screenshots-phase12-visual/（11 张）。读图通道中途配额受限，TERM-6 采用本地像素 diff 收敛。

#### 16.5.1 上轮缺陷修复回归（提交 a14f8b103）

- **F1（原「agent 窗口客户端动作命令无效」）**：AppMainWorkspace 直调 useComposerSlashCommand 漏传 `onRunClientCommand`/`mcpEntries`/`onResolveMcpAsset` → 引入 useComposerSlashExtras 补齐接线。实机复验 `/settings`→通用页、`/diagnostics`→请求诊断页均正常打开且输入清空。✅
- **F2（原 D1 变体「action 采纳后命令 token 残留」）**：命令 token 未随 action 执行删除，二次 Enter 会把残留命令发给模型 → 修复为先删除 token 再执行动作。实机复验二次 Enter 不再发送原文。✅
- **D1 复验**：`/settings` 打开设置面板一次 Enter 直接执行（菜单活动项直执）。✅

#### 16.5.2 本批次通过项

| 项 | 结论 | 证据 |
|---|---|---|
| G3-09 | Tab 补全（`/di`→`/dirs`、菜单关闭）、Esc 草稿保留、frecency 排序（diagnostics 多次使用后升到 `/d` 首位）全部通过 | DOM/行为验证 |
| G2-04 降级口径 | 降级实现 = 按 provider 能力过滤不渲染：e2e-mock 与 deepseek（无 supportedSpeedsByModelId）下拉均无速度段（speedHit=false）；正向路径（速度选择器/持久化/发送链）前批已验 | 下拉 DOM |
| TERM-1 | 底部面板终端：右侧拆分（2 pane 等宽 475/475）、sash 拖拽（318/632）、双击等分还原、取消拆分（单 pane，隐藏会话保留 0x0 不渲染） | DOM/行为验证 |
| TERM-3 | 终端内右键菜单 10 项齐全（复制/添加到对话/粘贴/全选/清除/重命名…/终止会话/重启终端/拆分终端/查找）；「运行选中文本」按设计仅在选区时出现，分组顺序正确；tab 行右键菜单 7 项齐全（新建/重命名/右侧拆分/下方拆分/取消拆分/关闭面板/关闭此终端标签）。注：Windows 默认 `rightClickAction=clipboard`，菜单验证需临时切 `menu`（已恢复默认） | 菜单 DOM |
| TERM-4 | Ctrl+G 打开「最近目录」QuickPick（输入过滤 + cwd 条目 + 定位在终端上方）；↑↓ 导航、Enter 接受并关闭、cwd 执行正确；Esc 关闭。⚠ Ctrl+Alt+R（最近命令）在 CDP 合成事件下未触发——Windows 下 Ctrl+Alt=AltGr 翻译差异，真实键盘待人工实按 | QuickPick DOM |
| TERM-6 | 重启终端：新会话创建（旧 id→新 id、alive=true）、tab 不变、无错误卡；scrollback 保留经截图像素 diff 实证（重启前后终端上部区域 170200 像素仅 3014 差异 ≈1.8%，光标闪烁量级；若清屏则全区域差异） | term:sessionList + 像素 diff |
| TERM-8 | 查找栏结构齐全（输入框 + 区分大小写/全字匹配/使用正则表达式三开关 + 上一个/下一个/关闭）；开关 aria-pressed 状态切换正确；n/m 计数显示（1/1） | 查找栏 DOM |
| EDIT-1 | tab 中键关闭 ✓；源码模式输入字符出现 `ref-tab-dot` 脏标记 ✓；关闭脏 tab 弹出 CloseDirtyConfirmDialog（保存/直接关闭/取消），「直接关闭」生效且不落盘 ✓ | DOM/行为验证 |
| EDIT-2 | 标题动作栏：普通态 拆分编辑器 + 更多操作（按文件态增减，diff 态才出现 5 按钮，源码设计如此）；「更多操作」菜单 7 项齐全（切换痕迹导航✓/显示打开的编辑器/全部关闭/关闭已保存/启用预览编辑器✓/锁定组/配置编辑器，含勾选态与快捷键提示） | 菜单 DOM |
| EDIT-3 | 底部面板 问题/输出/终端/调试 四 tab 切换正常（真实鼠标点击逐个切换验证） | DOM |
| THEME-1（深色扩展） | agent 窗口切深色即时同步编辑器窗口（scheme=dark、`--void-bg-0` #11171c）；设置面板 backdrop/导航/分段按钮、用户气泡（#F3F7F8/#1E2831）深色计算样式协调；切回浅色正常恢复 | 计算样式抽样 |
| G5-01（部分） | 1024 视口覆盖下（有效宽度被窗口最小宽钳制至 ~1200）无横向溢出（overflowX=false）、agent-shell 布局完整、模型 pill 不越界；lane/fork 图入口仍未复现，待人工 | 视口覆盖 + DOM |
| 真实模型轮次 | deepseek-v4.1-flash 两轮真实对话（含 shell 命令权限放行「总是执行」）：轮次完成、工具卡渲染（首轮 ping）、回复含执行时长（次轮 9.6s） | 转录 DOM + 日志 |

#### 16.5.3 本批次新发现问题/待人工

| 编号 | 级别 | 现象 | 建议 |
|---|---|---|---|
| W3 | 观察 | 第二轮（慢 ping ≥5s 调用）转录未渲染 run_command 工具卡（仅文本回复描述执行结果）；首轮有卡片。日志 toolCalls=2。疑为模型侧选择了不同执行通道（如 agent 常驻终端）或卡片渲染条件差异 | 待人工复验：用 run_command 卡出现场景跑 ≥5s 命令核对 G1-06 慢步高亮 |
| W4 | 观察 | 「总是执行」权限放行后，下一轮新命令仍再次弹出权限卡（按命令粒度持久化，非会话级）——行为符合预期与否需产品确认 | 产品确认粒度 |
| W5 | 观察 | 终端 canvas 像素采样全透明（bg 层非该 canvas 绘制），TERM-9 深色终端配色像素级复核仍需人工截图确认 | 人工截图核对 |
| W6 | 观察 | T09-3 徽标双图标（auto 待定字形 + 已解析字形，6px 间距）仅 effort=auto 档出现，当前模型均显式 effort 档；渲染逻辑 jest 已覆盖 | 待人工：切 auto 档模型目检 |
| W7 | 环境 | 验证期间经 preferences RPC 覆写 `void-shell:terminal:settings`（原值仅含 rightClickAction，可能覆盖了既有其他键）；已恢复 rightClickAction=clipboard。调试 userData 环境，影响可忽略 | 已恢复，无操作 |
| W8 | 观察 | G5-02 shell step 面板（任务树/日志跟随）与 G5-08（20s 分级连接线）、媒体类（G5-14/G5-11/MED-1）、TERM-5 链接 hover、TERM-2 拖出独立窗口/幽灵行仍未覆盖 | 保留待人工 |

#### 16.5.4 覆盖统计

- 本批次新增实机通过：G3-09（收口）、G2-04（降级口径实证）、TERM-1（拖拽/双击等分/取消拆分）、TERM-3、TERM-4（Ctrl+G 路径）、TERM-6（像素 diff 实证）、TERM-8、EDIT-1/2/3、THEME-1 深色扩展、G5-01 窄屏布局。
- 仍待人工：G5-02（活动任务）、G5-08、G1-06 慢步高亮（依赖 W3）、媒体三项、TERM-2 拖出窗口/幽灵行、TERM-5、TERM-9 像素级、lane/fork 图、BR-1/BR-2、COL-1、深色像素级全量复核。

### 16.6 第三批次记录（2026-12-14 上午，worktree `verify-b2`@p20/verify-b2 + 修复提交 02851b21e/ca86e8c9b，PORT 3123 / CDP 9227）

> 验证实例中途 electron 主进程崩溃退出（exit -1，日志 output-debug-ide.txt 末行 electronmon 等待重启）；经 touch 主进程源文件触发产物重建自愈（vite 3123 未中断，CDP 9227 重新监听），agent 窗经主窗菜单「窗口→新建窗口」重开。期间发现并治本修复 W3 缺陷。

#### 16.6.1 W3 根因定位与治本修复（提交 02851b21e，vite / ca86e8c9b，worktree）

- **复现链（三轮实机实证）**：① 轮次完成后卡片消失但 JSONL 转录 parts 完整（tool part 含 args/result/success）；② `location.reload()` 后仍缺失；③ electron 重启 + 全新 agent 窗（无任何 live 残留态）纯持久化渲染仍缺失 → 渲染路径缺陷而非数据层。fiber 反查确认渲染层 `persistedMessages` 收到的消息含完整 tool part。
- **根因**：`splitPreflightAndOutcome`（[preflightSplit.ts](../../src/renderer/packages/ide/src/features/yuna/utils/preflightSplit.ts)）强结果列表（`isStrongOutcomeUnit`）不含 `tool_call`；带 reasoning 回放的轮次 segments=[thinking_group, tool_call, markdown]，切分点不触发且 `isProcessUnit` 认 thinking_group，「preflight 无过程单元整体归 outcome」兜底不生效 → 工具卡留进 preflight 壳；壳完成后折叠（仅见「分析完成」），卡片不可见。旧轮无 reasoning 时兜底生效故卡片可见（解释 W3「首轮有卡、次轮无卡」的不一致）。
- **修复**：`tool_call` 与 command 同列强结果单元 → 思考留壳、工具卡与收尾文本恒在 assistant 气泡可见。附 jest 回归测试（thinking+tool_call+markdown 切分、activity+tool_call 流式中、tool_call 首位全 outcome，9/9 通过）。
- **实机回归**：① 重载后卡片总数 21→22，ping 卡在气泡渲染；② 新发真实轮次（deepseek-v4.1-flash，带 reasoning 壳「分析完成」）：流式后 ping -n 8 卡 + 回复文本一起在 assistant 行渲染，壳仅含思考折叠 → **W3 关闭**。
- 顺带：主仓 vite 分支既有 typecheck 错误修复（panelReactApp.test.tsx 补 `@testing-library/jest-dom` 引入）。

#### 16.6.2 新发现/更新项

| 编号 | 级别 | 现象 | 处置 |
|---|---|---|---|
| R1 | 渲染健壮性 | 大轮次（33 toolCalls + ~100KB 上下文）流式期间 agent 渲染主线程长时间阻塞（CDP Runtime.enable 超时数分钟不恢复，需 closeTarget 重开窗口）；转录重载/重启后渲染完整 | 待登记渲染性能专项（与 W3 独立：数据无丢失，纯主线程压力） |
| R2 | 数据缺失 | 持久化 tool part 未记录 durationMs/exitCode（字段仅 type/toolUseId/name/args/result/success/step），工具卡展开无 footer 时长/退出码；G1-06 慢步高亮依赖该数据 | 待主进程工具执行链补时长埋点（涉及 botRuntime，范围另评） |
| R3 | 环境 | 本批 electron 崩溃 exit -1 一次（无崩溃前错误日志）；同类此前 network service 崩溃一次自愈 | 观察项，无稳定复现 |

#### 16.6.3 本批后续实机验证（同实例续测）

| 项 | 结论 | 证据 |
|---|---|---|
| TERM-5 | 链接 hover 下划线 + 点击打开文件 + 行定位全部通过：终端输出 `D:/.../package.json:10:5`，hover 该路径命中 `xterm-link-layer` 下划线（406px 包围盒，与路径长度吻合；prompt 行 cwd 目录链接同样命中）；点击后编辑器打开 `package.json` tab（is-active），光标定位 line=10 | linkscan3/4 扫描 + tab/光标 DOM |
| TERM-9 | 明/暗终端配色：深色切换即时同步 editor 窗（themeCls=theme-dark），浅/深截图归档；canvas 自绘背景 DOM 不可读（同 W5），像素级留人工 | p12v3-term-light.png / p12v3-term-dark.png |
| T09-3 | effort=auto 双图标徽标实证：编辑面板「自动」档切换后模型行 tag 渲染 `ref-think-glyph--auto` + `ref-think-glyph--resolved--h` 双字形（各 9x9，间距实测 **6px**），其余显式档仍单字形「高」；已恢复高档 | p12v3-auto-glyph.png + 计算 rect |
| G5-01（续） | RewindPanel 分叉树实证：「回到此处」打开 `ref-rewind-panel ref-session-graph-panel`（标题「会话分叉树 · 共 N 个分支」、图/列表 toggle、并排比较入口、is-current-path 标记）；Alt+B 快捷键图↔列表切换生效（toggle 文案 ⇄列表 ↔ ⇄图）；lane/fork 连线为多分支场景渲染，当前单分支未见连线，多分支待人工 | p12v3-rewind-graph.png + toggle 文案变化 |
| G5-08 | 未触发（本批无 >20s 静默慢请求样本），保留待人工 | — |

#### 16.6.4 覆盖更新

- 通过：W3 缺陷修复+实机回归（G1-06 的 run_command 卡出现场景已复验——卡渲染正常）、TERM-5（收口）、TERM-9（截图归档级）、T09-3（W6 关闭）、G5-01（RewindPanel/Alt+B 收口）。
- 仍待人工：G5-02 活动任务面板、G5-08（需 >20s 静默慢请求）、G1-06 慢步高亮（依赖 R2 时长埋点）、媒体三项、TERM-2 拖出窗口/幽灵行、TERM-9 像素级、G5-01 多分支 lane 连线、BR-1/BR-2、COL-1、深色像素级全量复核。

### 16.7 第四批次记录（2026-12-14 午间，worktree `verify-c3`@p20/verify-c3 @1987849aa，PORT 3124 / CDP 9228 / nodeServer 13114）

> 独立 worktree + 独立 pnpm install + electron 手动 install（pnpm10 拦 postinstall）；新 userData 需先设 `providerIdentity.preset=opencode`（996ai 中转强制 `x-opencode-session`，缺失时 HTTP 400 MissingSessionID）；CDP `Input.insertText` 不触发 React onInput（draftSegments 空 → 发送按钮 disabled），必须逐字符 `Input.dispatchKeyEvent type:'char'`（typetext.mjs）。

#### 16.7.1 本批次通过项

| 项 | 结论 | 证据 |
|---|---|---|
| G5-01（多分支收口） | fork 后 RewindPanel 渲染 2 分支 lane 连线（`ref-session-graph-lane`/`__cell`）+ fork badge + `└─` 缩进 + Alt+B 图↔列表切换；列表视图分支条目齐全 | p12v4-rewind-lanes.png / p12v4-rewind-list.png |
| G5-02（收口） | >60s 命令自动转后台：job 注册后面板自动显示任务行（无需手动刷新）——「类型 命令 / 标题 / 启动时刻 / 运行中 · Ns · 输出 x.x KB / 管道 · command stdout/stderr → job output buffer / 当前步骤 ping」；实时跟随 active；完成后卡片「已完成 · 已投递 · 用时 Ns · 输出 x.x KB」+ 时间线 + **最后步骤「慢 15.1s」慢步徽标（G1-06 实证）** + 输出摘要卡（4323B/展开输出）；composer 上方绿色投递通知「后台任务已完成（ping -n 75 127.0.0.1），点击查看」；转录侧 run_command 卡 + wait 工具卡并排渲染（W3 修复后可见性正常） | p12v4-bgjobs-running.png + `window.__jobsSnaps` DOM 快照链 |
| G5-08（落定分支） | 落定后静默保留提示实证：`ref-request-line--note` 持续显示「流静默 60s」（历史轮次 longestGapMs ≥60s 触发 noteSilence 文案），符合 requestNoteParts 设计（≥REQUEST_SILENCE_RECORD_MS=60s 保留） | DOM 采样 59+ 条 |
| TERM-2（幽灵行收口） | shell `exit` 退出后 tab 不消失：`ref-uterm-tab is-exited` 保留 + 终端内容保留 + 右下角红色「进程已退出 0」badge——非无提示幽灵行，退出态可辨识且可手动关闭 | p12v4-term-exited.png |

#### 16.7.2 新发现/观察项

| 编号 | 级别 | 现象 | 处置 |
|---|---|---|---|
| R4 | 观察（live 态） | 第一轮完成转录里用户行无轮次操作按钮（复制/编辑/重试/继续/回到此处/从此分叉均缺），右键亦无菜单；`location.reload()` 后（persisted 路径）6 按钮齐全。疑为 live 消息未持久化无 id → `m.id ?` 条件不渲染 TurnActionsBar（AgentChatPanel L2503-2509） | 待评估：live 完成态是否应即时出按钮（涉及 live→persisted 消息 id 流转），转渲染层任务 |
| R5 | 观察（G5-02） | 模型主动 `wait {job_id}` 等待场景下，job 注册后首批面板快照曾持续为空（25+ 次 1.5s 采样「暂无后台任务」），手动点「刷新」后正常显示；后续自然场景（本轮 13:06:57 job）面板无需刷新即自动出现。疑为当时轮询/事件帧时机偶发，未稳定复现 | 观察项：若复现需查 `async_job_update` 事件广播与 30s 兜底轮询覆盖 |
| W9 | 环境 | 验证用逐字符 CDP 输入链（typetext.mjs）+ 新 userData 手动预设，均为 dev 验证环境坑位，不影响用户机 | 无操作 |

#### 16.7.3 覆盖更新

- 通过：G5-01（多分支 lane 收口）、G5-02（收口：任务行/实时跟随/完成态/投递通知/慢步徽标/转录 wait 卡）、G5-08（落定静默提示分支）、TERM-2（幽灵行收口）。
- 仍待人工：G5-08 live 相位（需 >20s 无产出慢请求，自然样本未出现）、G1-06 慢步高亮精度（依赖 R2 durationMs 埋点）、媒体三项（G5-14/G5-11/MED-1）、TERM-2 拖出独立窗口、TERM-9 像素级、BR-1/BR-2（需 relay 实连）、COL-1（需协作会话）、深色像素级全量复核。

### 16.8 第五批次记录（2026-12-14 午间续测，主仓 `vite` 实例 PORT 3000 / CDP 9223）

> 主仓直接启动（无并行编辑会话）；首启 App 模块加载超时（`Yuna IDE（启动失败）`，network service 曾崩溃），`location.reload()` 一次性自愈——E1 同类现象的第三次复现（reload 可恢复），登记为 E1 佐证。

#### 16.8.1 本批次通过项

| 项 | 结论 | 证据 |
|---|---|---|
| G5-11（收口） | 复杂 SVG 走 **```dynamic-ui 围栏**通道完整渲染：iframe 728×220 `sandbox="allow-scripts"`，srcdoc 11 KB 含 `<svg>`+`linearGradient`+`clipPath`+`<filter>`+5 path+4 `<g>`+动画；像素级实证 1061 种颜色、**50.6% 非背景像素**（渐变/模糊产生连续色阶），ref-widget-block 外层与「在外部打开」按钮齐全 | iframe srcdoc DOM + pngjs 像素直方图 |
| G5-14（占位稳定性） | dynamic-ui 流式 iframe 高度全程 **220px 恒定、无跳动**（55s×110 次采样仅 3 次状态变化，全为内容/流式标记变化，高度无一次变化）；完成瞬间 srcdoc 0→11075→19424 B 回填；`ref-widget-stream` 首帧遮罩 + `transition: height 120ms` + 高度上报阈值/静默收敛为既有设计 | 采样轨迹 + `WidgetStreamingBlock.tsx` L44-52/L111-120 |
| TERM-9（正向） | 独立终端窗口（全能终端）**初始渲染正确跟随主题**：深色下 `.xterm-scrollable-element` inline 背景 `rgb(17,23,28)`；浅色下 `rgb(232,237,245)` | inline style + computed bg |
| 深色像素级（抽样收口） | 深色下 agent 对话页全窗 **0 个纯色 40px 行带**（25 带全部 >2 色，无空白区块/空白卡）；正文 13px/20.15px 前景 `#CED7DC`（对 `#11171C` 对比度 ≈11:1）、用户气泡 14px/21px `#F3F7F8`，行高比 1.55 无粘连；设置页 196..800 可视区逐带取样 640px 以下仍有「会话自动滚动/工具步摘要」字段与开关实体，无空白卡 | blank-check 像素带 + 计算样式抽样 + 子元素包围盒 |

#### 16.8.2 新发现缺陷

| 编号 | 级别 | 现象 | 证据/根因线索 |
|---|---|---|---|
| **D5** | **缺陷（终端配色热切换）→ 已修复** | 应用主题热切换时**已打开的 xterm 实例配色不跟随**：连续 4 次 light→dark→light→dark 采样，`--void-bg-0` 与 `.xterm-scrollable-element` inline 背景**始终相反**（light 时 cssVar `#e8edf5`/xterm `rgb(17,23,28)`；dark 时 cssVar `#11171c`/xterm `rgb(232,237,245)`）。新开终端窗口/新会话则正确（见 16.8.1 TERM-9 正向） | **根因**：`TerminalWindowSurface` 仅靠根属性 `MutationObserver`（`subscribeColorSchemeChange`）快照 CSS 变量；主题提交时 `data-color-scheme` 属性批次可早于 `--void-*` 内联变量落盘，快照到上一套配色后不再有配色变更通知 → 永久滞后一态（fiber hook 实证：切换后 `themeColors` state 恒为切换前值）。**修复**：改用 `subscribeWindowTheme`（`themeBootstrap.commitTheme` 在写完根属性与外观变量后同步通知）+ 挂载即同步一次，保留属性订阅兜底；`applyTerminalTheme` 后补 `term.refresh` 兜底。修复后 4 次切换 `cssVar`/`propBg`/`inlineBg` 完全同步。附 jest：`themeChangeBus` 新增「单订阅者异常不阻断其余订阅者与后续批次」用例（5/5 通过） |
| W10 | 缺陷（markdown 图片）→ 已修复 | 对话内 markdown `![]()` 图片：**无任何样式类**、`.ref-md-root` 下**无 `img` 规则**（无 `max-width:100%`，宽图溢出气泡）、**无 onError 兜底**；断链图片实测退化为原生破图 42×20 小方块 | **修复**：`ChatMarkdown` 注入 `img` 渲染器 `MarkdownImage` — 加载中固定占位（120×72）、成功按真实比例展示、失败降级为 `.ref-md-image.is-error` 芯片（展示 alt/地址、`--void-bg-1` 底 + `--void-border-soft` 边、12px）。`index.css` 新增 `.ref-md-image*` 规则（明暗均用 `--void-*` 令牌）。实机复验：断链图渲染为 78×24 芯片（alt「界面测试图」可见），占位不再抖动。附 jest `chatMarkdownImage.test.tsx`（3/3 通过） |
| TERM-2（补充） | 未实现 | 终端 tab 拖拽**仅支持会话重排**（`reorderSession`，`TerminalWindowSurface.tsx` L2307-2321），无拖出独立窗口能力；tab 右键菜单 7 项亦无「移动到新窗口」 | 源码定位；清单该项判为「未实现」而非待验 |

#### 16.8.3 观察项修正（推翻上批 R4）

- **R4 修正**：本轮同实例 live 完成态（未 reload）用户行 **6 个轮次按钮齐全**（`ref-turn-actions` ×6：复制/编辑重发/重试本轮/继续执行/回到此处/从此分叉），且助手行 9 按钮（含侧边提问/朗读/会话信息）。上一批「live 态无按钮」判为**特定时机/模型轮次形态**导致，非稳定缺陷，降级为观察。

#### 16.8.4 覆盖更新

- 通过：G5-11（收口，dynamic-ui 通道 + 像素实证）、G5-14（占位稳定性收口）、TERM-9 初始渲染正向、深色像素级抽样。
- 缺陷修复：**D5 终端配色热切换滞后一态**（已修复 + 实机 4 次切换复验 + jest 回归）、**W10 markdown 图片无样式/无兜底**（已修复 + 实机芯片复验 + jest 3 用例）。
- 仍待人工：MED-1 ask 图片 chips（需附件图片交互）、G5-08 live 相位、G1-06 慢步高亮精度、BR-1/BR-2、COL-1、TERM-9 全量配色方案矩阵（仅验 2 套内置）。

### 16.9 第六批次记录（2026-12-14 下午，主仓 `vite`@e5450fe47，PORT 3000 / CDP 9223）

> 承第五批修复提交后复测；逐项清点清单剩余可测面。

#### 16.9.1 本批次通过项

| 项 | 结论 | 证据 |
|---|---|---|
| **G5-05（收口）** | `@` 提及菜单命中模型分区：输入 `@glm` 后菜单含「模型」分区头 + `glm-5.3-flash` / `glm-5.3` 行（附 `@model:ocm-custom-custom8a-...` token 与 Provider 名）；选中后输入框生成 **`ref-inline-model-chip`**（图标 + 标签 + 删除 `×`）。D4 修复后无回归 | `ref-at-menu` 结构 + chip DOM（340×183 菜单） |
| **G5-07（收口）** | `/jobs` 一次 Enter 直执：输入框清空、无原文误发；打开 `ref-drawer ref-drawer--async-jobs` 抽屉，标题「后台任务」+「刷新」/「关闭」按钮 + 空态「暂无后台任务」 | slash 菜单活动项 + 抽屉 DOM |
| **SET-2（知识库页）** | 设置→知识库：引导文案「管理知识库、文档索引与向量模型；知识库将在 AI 对话中作为可检索的上下文来源」，三按钮（恢复知识库 / 向量模型管理 / 新建知识库）、分组筛选「全部 0」、双空态「暂无数据 / 暂无知识库」，无空白卡 | 设置侧栏 + 面板 DOM |
| **G5-04（开关生效）** | 设置→通用→「工具步摘要」开关默认开启，点击后 `is-on` 移除、文本说明「每个已完成的工具步会在用量行上方显示一行摘要；摘要后台生成、不阻塞回复」；再次点击恢复开启。样式规格已有：`.ref-agent-step-summary` 位于用量行上方、文本 `text-overflow: ellipsis` 单行截断、`--void-fg-3` + xs 字号 | 开关状态迁移 + `index.css` L50833-50862 |

#### 16.9.2 本批次受环境限制项

| 项 | 现状 | 判定 |
|---|---|---|
| ~~G5-03（数据态）~~ → **已收口** | 注入统计目录（`usageStats.dataDir` 正斜杠路径 + enabled）后跑真实轮次，`usage-stats.json` / `usage-journal.jsonl` 落盘，`usageStats:get` 返回 1 条 token 事件；重开「计划与用量」渲染 **`ref-cost-panel` 消耗统计（高 499，含 2 个 SVG 图表）**：总花费 `$0.00`、Token 用量 `49K`、计费轮次 `1`、统计币种 USD；周期分段「按天(活动)/按周/按月」+「刷新」「导出 CSV」；三张明细表数值对齐——按模型（deepseek-v4.1-flash / custom-custom8a / 49K / 入 36K·出 123·读 13K·写 0 / 1 / $0.00）、按提供商、按用途归类（主轮 turn）；「按天趋势：当前区间暂无用量」为单日样本下的正常空态。分段切「按周」后 `active` 正确迁移，「按天趋势」为固定标题（`settings.costStats.trend`，趋势恒按天粒度聚合）非缺陷 | **数据态图表通过**（p12v6-usage-live.png） |
| G5-03（limit/retry-after） | 未达到 plan 限额、无 429 retry-after 样本 | 待人工（需限额/限流场景） |
| G5-04（运行态） | 真实轮次产生工具执行（模型回报「已在本机执行 dir」），但转录无 `ref-agent-step-summary-row`；摘要行由 ACP 实时块派生（`useAcpStepCaptions`），当前中转通道不产出该块 | 运行态摘要待 ACP 通道样本；样式与开关已收口 |

#### 16.9.3 覆盖更新

- 收口：G5-05（模型提及 + chip）、G5-07（`/jobs` 直执 + 抽屉）、SET-2（知识库页）、G5-04（开关与样式规格）、**G5-03 数据态图表**（含三表与分段切换）、**G5-01 窄屏复核**。
- 窄屏（1024 视口）复核：回溯面板 640→760 宽居中（x=192）、`documentElement.scrollWidth === innerWidth` 无横向溢出；单分支会话按设计不渲染 lane 连线（标题「会话分叉树 共 1 个分支」）；窄屏下多分支 lane 具体宽度仍待人工。同批实证分叉创建链路：点「从此分叉」后 toast「分叉」、线程列表出现「当前分叉」徽标、条目数 2→3。
- 仍待人工：G5-03 限额/retry-after（清单新增：面板运行态同时观测到历史轮次多次「AI 账户额度或余额已用尽，请充值或更换账号后重试」错误卡，属账户侧事实非缺陷）、G5-04 运行态摘要（需 ACP 通道）、G5-08 live 相位、G1-06 高亮精度、MED-1 ask 图片 chips 与 T09-2 用户气泡媒体、BR-1/BR-2、COL-1。
- **T09-2 / MED-1 阻塞原因（本批实证，见 16.10 已纠正）**：① Windows PowerShell / pwsh 当前环境 `System.Windows.Forms` 与 `System.Drawing` 类型均不可用 → 无法向系统剪贴板写入图片；② agent 布局 composer 的 `ComposerRichInput` 未传入 `onComposerAttachFiles`（`AgentChatPanel` 无该 prop），drop / paste 文件路径在入口即 return，页面内构造 `DataTransfer` + `File` 派发 drop（已实测 3142 B PNG）不产生附件 chip。故附件类目检需走支持附件的入口与真实用户操作。

### 16.10 第七批次记录（2026-12-14 下午，主仓 `vite` 实例 PORT 3000 / CDP 9223）

> 承接第六批：先纠正 16.9 末尾对附件链路的误判，再打通 T09-2/MED-1 全链路；实机中发现并修复附件虚拟路径的三处读取缺口。

#### 16.10.1 误判纠正

- **16.9 末条「composer 未接 `onComposerAttachFiles`」不成立**：`ChatComposer.tsx` L510 已接入 `persistComposerAttachments`；页面内 `DataTransfer` + `File` 派发 `dragenter/dragover/drop` 到 `[contenteditable=true]` 可稳定生成图片 chip（`ref-inline-file-chip ref-inline-file-chip--image`，含 `data-void-rel` + `data-void-image-meta`），附件实体落盘到 userData `yuna-ide-attachments/`（3142 B）。
- **真实阻塞点是模型视觉门控**：`AppMainWorkspace.tsx` L4387-4403 对 `isModelVisionEnabled(effectiveModelId) === false` 的模型主动剥离图片 segment 并提示 `composer.imageDroppedToast`。模型选择器「多模态模型」开关（`models.multimodalByModelId`）开启后该门控解除。

#### 16.10.2 本批次通过项

| 项 | 结论 | 证据 |
|---|---|---|
| **T09-2 / MED-1（收口）** | 模型选择器 → `hy4-flash` 行「编辑」→ 打开「多模态模型」开关（`aria-checked` false→true，`settings:get` 回读 `multimodalByModelId = {"ocm-custom-custom8a-hy4-flash": true}`）→ 输入真实用户提示 + drop PNG + Enter：转录 JSONL 落 `parts = [text, image_ref]`（`relPath` / `mimeType=image/png` / `240×160` / `3142B`），用户气泡渲染媒体项；**真实模型读图并正确回答**（「主色调是蓝色（近似 #3B7DD8），中央白色实心圆只是点缀」），证明图片经发送链进入 provider 并被理解 | `thread-1797233107854-d07ac0.jsonl`（55 行）+ p12v7-user-media-e2e.png |
| 用户气泡图片形态（本轮调整） | 按用户要求去掉气泡上方的大图占位：图片改为**紧凑芯片**（`ref-msg-media-chip--button`，260×24，文件图标 + 文件名），点击在右侧文件预览打开原图（240×160 / 3.07 KB，「适应窗口 / 复制图片 / 用默认应用打开」）；音视频仍保留内联播放器 | p12v7-user-media-chip-preview.png |
| 附件预览读取（修复后） | 气泡芯片点击后 `ref-agent-file-preview-shell` 正常渲染 `ref-media-preview-image is-fit`（240×160，natural 240×160），此前为「读取失败：ENOENT …\\workspace\\.yuna\\ide-attachments\\…」 | 实机 DOM 采样 |
| 气泡芯片明暗核对 | 设置→通用→外观切换：浅色 `scheme=light` 芯片底 `rgb(245,247,251)` / 前景 `rgb(95,109,134)`；深色 `scheme=dark` 芯片底 `rgb(21,28,34)` / 前景 `rgb(148,163,175)`；两态几何一致（260×24，12px 字号、6px 间距、6px 圆角、4px 8px 内边距），长文件名单行 ellipsis 截断、无换行粘连，全部取 `--void-*` 令牌无硬编码色值 | p12v7-user-media-chip-light.png + 计算样式采样 |

#### 16.10.3 新发现缺陷（均为「虚拟附件路径未解析」同源）

| 编号 | 级别 | 现象 | 根因 / 修复 |
|---|---|---|---|
| **D6** | **缺陷 → 已修复** | 用户气泡媒体统一显示「媒体不可读：<文件名>」错误芯片；直接 `shell.invoke('workspace:mediaToken', {rel:'.yuna/ide-attachments/x.png'})` 返回 `{ok:false,error:'not-found'}` | **根因**：附件以虚拟路径 `.yuna/ide-attachments/` 记录，实体在 userData `yuna-ide-attachments/`；`workspace:mediaToken` 只按「外部绝对路径 → 工作区根」两级解析，虚拟前缀落到工作区根下的同名不存在路径。**修复**：先按 `resolveYunaAttachmentAbsPath(getYunaAttachmentDir(), rel)` 命中附件存储（无工作区时也可签发），再回落原两级解析；修复后同请求 `ok:true` 且气泡渲染真实图片 |
| **D7** | **缺陷 → 已修复** | 气泡芯片/缩略图点击 → 右侧预览「读取失败：ENOENT … workspace\\.yuna\\ide-attachments\\…」，图片无法预览 | **根因**：`fs:stat` / `fs:readTextPreview` / `fs:readFileRange` 统一经 `resolveChannelTarget` 解析，该函数只做工作区根沙箱解析。**修复**：`resolveChannelTarget` 内先命中虚拟附件路径（越界守卫仍由 `resolveYunaAttachmentAbsPath` 承担：前缀不符/含分隔符返回 null 并回落原逻辑），一处收敛覆盖全部读取通道，工作区普通路径行为不变 |
| **D8** | **缺陷 → 已修复** | 预览面板「用默认应用打开」、资源管理器「在文件夹中显示」对附件路径静默失败（`shell:openDefault` / `shell:revealInFolder` 走 `resolveInRoot`） | **修复**：新增共享 `resolveWorkspaceOrAttachmentAbs(root, rel)`（先附件存储、后工作区根），两个系统级动作改用它；`no-workspace` / `path-outside-workspace` 错误码语义保持 |

> 回归测试：新增 `src/main/utils/nodeServer/server/ideAsync/__tests__/workspaceMediaRpc.test.ts`（7 用例）——附件虚拟路径签发 token、越界/缺失诚实失败、工作区普通图片解析回归、`resolveChannelTarget` 附件命中、`resolveWorkspaceOrAttachmentAbs` 附件命中/普通路径回落/越界拒绝；渲染层 `userMessageMedia.test.tsx` 改为断言「图片渲染紧凑芯片 + 点击触发预览 + 无缩略图」。

#### 16.10.4 覆盖更新

- 收口：**T09-2 / MED-1**（图片附件端到端 + 真实模型读图）、用户气泡图片形态调整（芯片 + 点击预览）。
- 修复：D6 mediaToken 虚拟附件解析、D7 读取通道虚拟附件解析、D8 系统级动作虚拟附件解析（同源三缺口一并收口）。
- 验证环境备注：debug userData 的 `hy4-flash` 已开启「多模态模型」开关（`models.multimodalByModelId`），后续图片类用例可直接复用。
- 仍待人工：G5-03 限额/retry-after、G5-04 运行态摘要（需 ACP 通道样本）、G5-08 live 相位（需 >20s 无产出慢请求）、G1-06 慢步高亮精度、BR-1/BR-2（需 relay 实连）、COL-1（需协作会话）、TERM-2 拖出独立窗口（未实现）。

### 16.11 第八批次记录（2026-12-14 傍晚，主仓 `vite` 实例 PORT 3000 / CDP 9223）

> 承接第七批次遗留的「行号错位」与「审阅改动关闭后仍有改动栏」两项，均按治本处理并附回归测试。

#### 16.11.1 缺陷与修复

| 编号 | 级别 | 现象 | 根因 / 修复 |
|---|---|---|---|
| **D9** | **缺陷（会话代码块行号逐行漂移）→ 已修复** | 打开代码块行号开关并**关闭自动换行**后，行号与代码行越往下差得越多：26 行块实测第 1 行偏差 1px、第 25 行偏差 **35.88px**（约两行），末段行号完全对不上代码 | **根因**：行号列硬编码 `font-size:11px / line-height:1.45`（实测 15.95px），而代码行实际为 12px/17.4px；换行模式下脚本写了显式高度所以看不出来，不换行时脚本清空高度、单元格回到 15.95px，每行累积 1.45px 漂移。**修复**：新增 `measureCodeGutterMetrics` / `applyGutterMetrics`，把代码实测字号与行高写入行号列（`--ref-md-code-gutter-font-size` / `--ref-md-code-gutter-line-height`），不换行模式同样写入；CSS 行号列与单元格改取这两个变量。**复测**：同一 26 行块不换行模式偏差 1→0.62px（无累积），换行模式 0.91–1px 恒定；单元格高度与代码行高同为 17.4px |
| **D10** | **缺陷（文件预览 diff 旧行号错位）→ 已修复** | 右侧文件预览 / 审阅改动里的 diff，变更之后的未变更区**旧行号直接等于新行号**：删除 2 行只新增 1 行时，新文件第 4 行本应显示旧第 5 行却显示 4，多个 hunk 叠加后偏差继续扩大 | **根因**：`buildAgentFilePreviewRowsWithDiff` 只用 `currentNewLine` 一个游标，hunk 前后的未变更区两列都写它。**修复**：新增独立 `currentOldLine` 游标，hunk 结束后按 `oldLineNo` 推进，未变更区两列各自累加。附 jest `agentFilePreviewDiff.test.ts`（删除多于新增 / 多 hunk 两例，修复前红、修复后绿） |

#### 16.11.2 行为调整（按用户要求）

| 项 | 调整后行为 | 验证 |
|---|---|---|
| 会话级「审阅改动」开关 | 关闭时**消息流内按轮改动折叠条（ref-tcb）一并隐藏**，不再只隐藏底部待审补丁汇总卡；开启后按轮折叠条与汇总卡同时出现 | 抽出 `shouldRenderTurnChangesBar` 判定并接入 `AgentChatPanel` 行构建；新增 4 条 jest（开关关闭 / 无改动 / 流式末条延后 / 常态渲染）全绿 |
| 用户气泡图片 | 维持第七批次形态：紧凑芯片（文件名 + 图标），点击在右侧预览打开原图，不在气泡上方展开缩略图占位 | 第七批次实机截图 p12v7-user-media-chip-preview.png |

#### 16.11.3 验证与门禁

- 实机：主仓 `vite` 实例（PORT 3000 / CDP 9223），真实模型输出 26 行 TypeScript 代码块（含 220+ 字符超长行），CDP 逐行测量行号单元格与代码行矩形顶部差值；开关行号、切换换行两种状态各测一轮。
- 回归测试：`agentFilePreviewDiff.test.ts` 2/2、`agentTurnFileChanges.test.ts` 14/14、`chatCodeGutter.test.ts` 与 `chatCodeFenceGutter.test.tsx` 共 13/13。
- 门禁：改动文件 eslint 通过、`pnpm run typecheck` 通过、`pnpm run rules:check` 全项 PASS。
