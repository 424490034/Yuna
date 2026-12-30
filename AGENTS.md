# AGENTS.md

- 本项目为 React + TypeScript 前端应用（含 Electron 渲染进程/主进程架构）
- 包管理器：pnpm
- 样式方案：styled-components
- UI 组件库：antd

## 核心行为准则（最高优先级）

> 本规则权重高于本文件所有其他规则，任何场景下必须遵守，不可因其他规则而跳过。

- **设计先行，确认后动**：进行功能开发、技术设计、方案制定时，必须持续主动向用户提问，澄清所有设计细节、边界条件、实现偏好，不得跳过追问直接进入实现。
- **95% 置信度门禁**：在未达到 95% 以上的把握前，严禁动手编写实现代码。只有当所有关键设计决策（技术选型、接口定义、数据结构、交互流程、异常处理）均已与用户确认且无歧义时，方可进入编码阶段。
- **宁可多问，不可错做**：当存在多个合理实现方案、或对需求理解有不确定之处时，必须暂停并向用户提问，不得自行假设或选择默认方案。
- **参考项目搬运优先**：当用户明确要求搬运/移植参考项目时，后续实现优先复用参考项目已有实现与调用链；除存在不可行、冲突或用户另行指定外，直接按参考实现推进，不再进行其他方案比较或选择。
- **交互必须节流防重复**：所有点击类交互（按钮、菜单项、图标、表单提交、快捷键、双击/拖拽落点）在触发异步操作或状态变更时必须做节流/防抖或进行中禁用，禁止出现同一动作被重复触发导致重复请求、重复建窗、重复提交、队列堆积；请求期间必须提供 loading 或禁用反馈。
- **操作按钮默认 icon + title**：非特殊指定，后续交互操作默认使用纯图标按钮 + 原生 title 文本（并补 aria-label），不额外堆叠可见文字；表单主/次提交等特殊场景可保留文字按钮。
- **核心文件测试强制**：`utils/`、`hooks/`、`services/`、`models/` 纯逻辑层与 `src/main/` 主进程核心逻辑，新增或改动必须配套 jest 测试（不强制先写测试的 TDD 流程，测试先写后写不限）；UI 组件/页面不强制单测，按验收驱动
- **连续工具调用超 60 需策略审查**：单次任务内工具调用达到 60 次时，必须暂停并评估当前策略是否仍在有效推进目标。如果产出效率低、在空转或陷入细节探索循环，应调整方法（如批量读取源码后集中落码、减少逐条验证、合并多个 patch 为一次提交）再继续。

## Project Structure

src/
├── components/ # 通用组件（PascalCase 命名）
├── pages/ # 页面组件
├── hooks/ # 自定义 Hooks
├── services/ # API 请求封装
├── models/ # 状态管理
├── utils/ # 工具函数
├── typings/ # 类型定义
└── constants/ # 常量

## Build Commands

- pnpm run install:all # 安装全部依赖
- pnpm run start # 启动开发服务器
- pnpm start:debug # 模型自主调试模式（CDP/Inspector 端口 + ready.json 就绪探测，SOP 见 docs/agent-debug.md）
- pnpm run start:debug:ide # ide yuna 调试模式（独立 CDP 9223/Inspector 9230 + ide 启动，ide yuna 改动调试必用）
- pnpm run package # 生产打包
- pnpm run lint # ESLint 检查（全量走分片低内存执行；只查改动文件用 lint:changed）
- pnpm run typecheck # TypeScript 类型检查（默认串行；--parallel 显式并行）

### dev 调试实例工作区原则（强制）

- **背景**：dev 模式下应用生命周期由 vite 驱动，监视的是本仓库源码树——任何会话对 `src/main/**` / `src/main/preload.ts` 依赖图的改动（含 git checkout/merge/pull 等批量触碰文件的操作）都会触发 dev 实例主进程重建并重启整个应用（所有窗口、所有工作区），preload 变动则触发全部窗口 reload。其他并行任务/工作区窗口只是受害者，不是监视对象
- **规则**：实机验收/调试实例跟随「当前代码所在工作区」启动：当前代码在主仓就在主仓直接启动 dev 实例，当前代码在独立 git worktree 就在该 worktree 启动；不要求为实机验收另建 worktree。启动前确认实例运行的就是待验证的工作区与代码状态
- **操作**：在目标工作区根目录执行 `pnpm start:debug*` 系列脚本；当前代码在 worktree 且需要安装依赖时，在 worktree 内执行 `pnpm install`（或复用主仓 node_modules 时确认无路径冲突）；调试结束清理临时实例与 worktree
- **并行编辑注意**：dev 实例会监视其启动工作区的源码树；同一工作区若还有其他会话同时编辑，先协调/暂停，避免他方修改触发本实例重建而干扰验收。确需隔离时再临时使用独立 worktree
- **多实例端口隔离**：同一机器并行运行多个调试实例时（主仓或 worktree），必须为每个实例分配独立 `PORT` / `YUNA_DEBUG_CDP_PORT` / `YUNA_DEBUG_INSPECT_PORT` / `YUNA_DEBUG_USER_DATA`（`PORT` 为 vite + nodeServer 代理 + 页面 URL 的唯一权威端口，`strictPort` 冲突显式失败）；`scripts/start-debug.mjs` 支持外部 env 覆盖，细则见 `docs/rules/development.md` §三·2
- **注意**：worktree 内无 husky（提交用 `--no-verify`，pre-push 门禁全量把关等效）；worktree 路径不在 electronmon/vite 监视树内的只有独立路径实例，同一工作区内的并行编辑会触发该实例重建

## Coding Style

**TypeScript**

- 使用 interface 定义 Props
- 组件使用 React.FC <Props></props> 或函数声明
- Never 使用 any 类型
- 生成代码绝对不允许 any 存在
- 没有使用的变量直接移除
- 函数入参超过 3 个则需要改为对象入参
- 尽可能使用静态 import

**样式**

- 页面代码强制使用 styled-components 进行编写，特殊情况除外
- Never 使用内联样式
- Never 硬编码颜色值
- src\renderer 下的颜色代码，强制使用 src\renderer\src\styles\Color.ts，如果没有则添加
- src\renderer 下的字体代码，强制使用 src\renderer\src\styles\FontSize.ts，如果没有则添加
- src\renderer 下的字重代码，强制使用 src\renderer\src\styles\FontWeight.ts，如果没有则添加
- **yuna 主题一致性（强制）**：`src/renderer/packages/ide/src/features/yuna` 下的 UI 必须遵循 yuna 主题视觉语言，不得自造一套外观：
  - 优先复用 `features/yuna/styles/index.css` 的共享类（`ref-settings-panel`/`ref-settings-agent-card`/`ref-settings-git-field`/`ref-mcp-server-*`/`ref-mcp-status*` 等）与 `--void-*` 主题变量；
  - 新增样式一律追加到 `index.css` 并只使用 `--void-*` 令牌（颜色、圆角 `--void-radius-*`、字号、间距），禁止引用其他模块的私有主题对象（如 `codeCliTheme`）顶替、禁止硬编码视觉值；
  - 视觉规格沿用既有共享类定义：卡片 `1px solid var(--void-border-soft)` + `var(--void-bg-1)`，标题/描述/标签字号取既有类（卡片标题 14px/600、列表行标题 13px/600、描述 12px/`var(--void-fg-3)`、行内标签 12px/`var(--void-fg-2)`），字段行间距 6px、区块间距 12px；
  - 对话框优先沿用 `ThemeModal` 范式；确需 Drawer 时必须使用同一套 `--void-*` 令牌与卡片排版，禁止 antd 默认外观直接裸用；
  - 交付前必须在明暗两套主题下实机核对视觉与文字间距（字间/行间不得粘连）。
- **表单选择行（全局 UI 规则）**：字段行里的 checkbox、radio、switch 必须与说明文字横排（控件在左、文字在右、垂直居中），不得继承纵向 `.field` 的 `flex-direction: column` 而让控件独占一行；新增选择行沿用 SA 的 `.field:has(> input[type='checkbox'], > input[type='radio'], > .switch)` 兜底规则，不能只写 `display: flex` 而不覆盖 `flex-direction`。

**路径别名**

- @/_ → src/_

**数据目录（强制，防安全软件锁定）**

- 打包版默认 `userData` 是安装目录同级的 `yuna_database`（例：`D:\yuna_prod\yuna.exe` → `D:\yuna_database`）；创建或写探测失败才回退 Electron 默认 `%APPDATA%\Yuna`。逻辑在 `src/main/bootstrapUserData.ts` + `src/main/utils/userDataPath.ts` / `userDataDirPrepare.ts`，`vite.config.ts` 的 banner 还有一份同步副本，两处必须一起改。
- 安装器（`assets/installer.nsh` 的 `customPageAfterChangeDir` 数据目录页）支持三选一：系统默认（`%APPDATA%\Yuna` + 系统 `%TEMP%`）/ 安装目录同级 `yuna_database` / 自定义数据根目录（如 `D:\YunaData`，`userData` = 该目录，`TEMP` = 该目录下的 `temp`）。选择写 `$INSTDIR\yuna-data.ini`（`[data] mode=system|yuna_database|custom`、`root=`，UTF-16LE），升级时回显；bootstrap 与 vite banner 都要读取它（`src/main/utils/installerDataChoice.ts` 解析）。
- 新增应用数据读写一律走 `app.getPath('userData')`（worker/子进程用注入的 `YUNA_USER_DATA_DIR`）；禁止硬编码 `%APPDATA%\Yuna`、`app.getPath('appData') + Yuna`、`~/.yuna` 作为新数据目录。旧 `%APPDATA%\Yuna` 只允许兼容读取或 fallback。
- 打包默认目录生效后，宿主会设 `process.env.YUNA_USER_DATA_DIR = userData`，并把 `TEMP`/`TMP` 指到 `<userData>\temp`；依赖 `os.tmpdir()` 的沙箱/worker 随之走新目录，不要再自行拼 `%TEMP%`。
- 新增独立目录/发现文件/守护进程存储时，必须确认主进程、worker、daemon、原生主机（如 browser relay 的 `relay-endpoint.json`）都跟随 userData；只 `app.setPath('userData')` 不够。
- 相关改动须带 `bootstrapUserData` / `userDataPath` / `userDataDirPrepare` 的 jest 用例；代码里再出现 `%APPDATA%\Yuna` 必须注明是只读兼容或 fallback。

**React 编码**

- react 编码强制使用 useCallback、useMemo
- useEffect 严禁依赖 useCallback 的函数和普通函数，应极力避免 useEffect 死循环
- Never 在渲染路径中执行耗时操作
- Never 在列表渲染中省略 key

**组件使用**

- src\renderer 下的页面代码所使用组件优先使用 src\renderer\src\components，如果没有则使用 antd 组件
- src\renderer 下的表单代码所使用组件优先使用 src\renderer\src\components\Form，如果没有则使用 antd 组件
- src\renderer 下的常量代码所使用组件优先使用 src\renderer\src\consts，如果没有则使用 antd 组件
- Select 组件使用 options 的写法
- 表单组件提交表单尽可能使用 onFinish，Modal 组件如果仅嵌套 Form，则默认使用 Form 的 shouldShowFooter 对应操作按钮
- 涉及表单代码生成，应使用 antd Form 表单来进行设计，涉及字段监听可以使用 Form.useWatch
- **Modal 挂载规则：所有 Modal.confirm 及自定义 Modal 组件必须设置 getContainer 挂载到当前窗口容器内（document.getElementById(containerId)），禁止挂载到 document.body，避免被其他窗口遮挡**
- **Loading 强制规则：所有与后端通信的按钮、表单提交、操作触发的元素，必须在请求期间强制添加 loading 状态**
  - 按钮使用 Button 组件的 loading prop：<Button loading={isLoading} onClick={handleSubmit}>
  - 自定义触发元素（Dropdown、Menu.Item、Icon 等）需要手动管理 loading 状态并禁用点击
  - 表单提交按钮在 onFinish 执行期间必须处于 loading 状态，防止重复提交
  - 本质要求：**任何发起后端请求的交互元素，在请求完成前必须让用户感知到"操作正在执行"**，避免用户重复点击导致请求风暴

**请求封装**

- src\renderer 下的 axios 请求代码，强制使用 src\renderer\src\hooks\useRequest，如果是分页接口强制使用 src\renderer\src\hooks\usePageRequest

**进程通信**

- 渲染线程禁止使用 require，主进程尽可能避免使用 require
- **核心规则：渲染进程与主进程通信优先采用 nodeServer（Express API）方式，仅当 nodeServer 不适用时才回退到 Electron IPC。** 文件读写、配置查询、系统调用等场景统一走 nodeServer 路由。
- nodeServer 的 handler 定义在 src/main/utils/nodeServer/server/ 下，通过 NodeIPCServerUrl 枚举 + LogicStrategyPattern 注册
- 渲染侧通过 useRequest hook（src/renderer/src/hooks/useRequest.ts）调用 nodeServer 接口，指定 url: NodeIPCServerUrl.XXX 和 method: 'post'
- nodeServer/router 的 api 声明，默认声明 POST 接口，如需 get 需在
  odeServer\router\index.ts 指向声明
- 除指定外，nodeServe 下的接口统一采用 post 通信
- 适合 IPC 的场景（nodeServer 不适用）：需要长期响应的流式推送、WebSocket、Electron 原生对话框（dialog.showMessageBox 等需要 BrowserWindow 句柄的操作）

**长连接与连接池（强制，历史事故）**

- **禁止渲染层对 nodeServer 建立按窗口常驻的 HTTP 长连接**：包括 `EventSource` / SSE / 长轮询 / `fetch` 流式响应
- **原因**：Chromium 对同一源（协议 + 主机 + 端口）的 HTTP/1.1 并发连接上限为 **6 条**，且该上限在**同一 Session 内的全部窗口之间共享**。每窗口 2 条常驻流时，开第 3 个窗口即达 6 条上限，此后所有 `POST /api/**` 都排在连接池外拿不到连接，30 秒后被 axios 超时中断，DevTools 表现为整片接口 `canceled`，且**服务端访问日志完全没有这些请求记录**（请求从未到达 Express）
- **正确做法**：流式/推送类数据一律走 IPC
  - 主进程 → 渲染层：`webContents.send` 推送单帧或事件
  - 渲染层 → 主进程：`ipcRenderer.invokeMessage` 声明订阅 / 退订（按需 attach、卸载 detach），主进程按 `webContents` 登记订阅者，窗口 `destroyed` 时自动清理
  - 订阅建立后用 invoke 主动拉取一次全量快照，消除「订阅前已发生的变更」首帧竞态
- **主进程广播通道选型**
  - 发往 IDE 独立窗口（含 agent / editor / browser / terminal 等 surface）：`broadcastToYunaWindows`（src/main/utils/routerWin/ide/yunaAppWindow.ts）
  - 发往主窗口与壁纸窗口：`broadcastToAllWindows`（src/main/utils/nodeServer/utils/ipcBroadcast.ts）
  - 禁止直接用 `BrowserWindow.getAllWindows()` 自行遍历（会漏掉窗口身份与主题订阅裁剪语义）
- **例外**：仅当能证明任一时刻全应用只存在一条该连接（如会话级单例 WebSocket）时，才可使用 HTTP 长连接；新增前必须在 PR 说明中写明连接数上界
- **排查特征**：出现「接口全部 canceled / 长时间 pending / 前端无响应但 UI 可点 / 服务端日志无对应请求」时，优先怀疑连接池耗尽——用 CDP `Network.enable` 抓 in-flight 请求，并在主进程侧检查目标端口上 `_getActiveHandles()` 的长连接及其 `parser.incoming.url`

**插件路由反代边界（强制，历史事故）**

- **宿主命名空间优先**：nodeServer / vite 中任何「页面 origin → 插件 webServer」的反代中间件，必须先判定宿主保留命名空间再决定是否转发。保留清单以 `src/main/utils/aiRuntime/ide/plugins/cordis/cordisPluginRouteProxy.ts` 的 `HOST_RESERVED_ROUTE_PREFIXES` 为唯一权威（当前含 `/api`、`/public-api`、`/manage-api`、`/osa`、`/plugin-api` 等）；新增宿主根路由（含共享文件夹/静态托管动态前缀）必须同步登记，插件注册同名首段（如 `/mcp`、`/yuna`）不得接管
- **路由段匹配位置受限**：只允许两种位置命中插件路由段——请求路径首段，或白名单页面挂载前缀（`/packages/ide`、`/packages/ide/ide.html`）后的第一段；禁止在整条路径任意位置或更深层级搜索路由段，且命中判定与转发重写必须共用同一匹配结果
- **原因**：cordis 插件按首段注册 webServer 路由，若反代在任意位置命中，`/api/mcp/list-prompts`、`/api/yuna/window/manage` 会被当成插件路由转发到 webServer 并返回 404，表现为「打包后接口整片 404、窗口操作失效、IDE 设置每次打开回默认」；dev 态因 userData 隔离不加载这些插件、且 vite 代理只放行 `^/plugins` 与 `^/dsh-*`，问题只在打包态复现
- **强制回归**：新增或修改此类反代必须补三态用例——宿主命名空间放行、根级同名段转发、页面挂载前缀重写（示例：`src/main/utils/aiRuntime/ide/plugins/cordis/__tests__/cordisPluginRouteProxy.test.ts`）

**代码组织**

- 页面生成代码应尽可能组件化，避免臃肿组件，每个文件最大不超过 250 行代码
- 生成代码遵循单一职责原则
- src\renderer 下的页面代码应尽可能组件化，每个文件对应一个组件，在当前页面文件夹下组件放到 components 文件夹下，hook 放到 hooks 文件夹下，类型放到 types 文件夹下，方法放到 utils 文件夹下，没有则创建
- **Feature 根页面文件（eatures/<name></name>/index.tsx）仅做组装：读取状态 + 包裹 Provider + 渲染 Content 组件。所有业务逻辑（状态管理、事件处理、快捷键等）提取到独立的 Content 组件（如 NotepadContent、OpenClawContent）中，根页面不包含任何页面逻辑代码**
- 为保证代码简洁，tsx 和 ts 文件内部代码，每个函数和变量都要添加注释，注释要中文，注释要简洁，注释要在代码前一行，代码结束后需进行添加换行
- 代码结束后应换行，增加阅读性
- **注释溯源禁令（机械校验强制拦截）**：注释只描述本仓库行为本身，禁止出现任何参考项目/仓库名称（如 cherry-studio、Cherry、ClawX、Async 等）与溯源表述（同步自、移植自、照搬、摘自、参照、对标、对齐、基准、原版、参考实现等）。违反由 `pnpm run rules:check`（scripts/check-comment-sanitize.mjs）强制拦截，无豁免注释机制；功能性标识符不受影响（如 git cherry-pick、内部 Provider 名）
- .cpp 文件不能有中文注释

**质量检查**

- **本地检查分层（防大仓库拖垮机器）**：日常与提交走增量（`pnpm run check:fast`、`lint:changed`、`typecheck:changed`）；全量 `pnpm run check` 仅作显式低内存模式（默认最多 2 路并发、typecheck 串行、lint 分片），全量兜底交给 pre-push 与 CI
- **门禁内存上限约束（禁止改回高内存默认）**：`typecheck` 默认串行单元（峰值约 2.5GB），`--parallel` 仅显式使用；全量 lint 走 `scripts/lint-shard.mjs` 分片（默认 4 片、2 并发、单分片堆上限 3072MB，可用 `LINT_SHARDS` / `LINT_CONCURRENCY` / `LINT_HEAP_MB` 调整）；`check-parallel` 未显式指定并发时按可用内存自动降为串行（`CHECK_CONCURRENCY` 显式覆盖）；Jest 默认最多 4 worker、空闲 worker 内存上限 1024MB
- 代码检查仅在全部开发任务完成后集中执行一次（ts / eslint / typecheck），不要每完成一个子任务或每个节点都运行；存在报错必须修复，且只检查修改到的文件即可，无需全量检查
- 除特殊情况外，禁止使用 eslint 注释关闭 eslint 校验
- 代码检查必须串行执行：lint、typecheck、test、build 等门禁禁止并行，必须前一项完成并通过后再执行下一项，避免资源争抢与假结果
- 任务完成后必须检查 UI 完整性：涉及界面、交互、设置或消息渲染的改动，需实际打开关键页面核对无空白区块、无重复标题/卡片/字段/消息；发现问题先修复再交付，并在交付说明中附检查页面与结论

**实机验收测试**

- IDE 实机验收统一使用 `pnpm run start:debug:ide`；按「dev 调试实例工作区原则」在当前代码所在工作区启动
- 优先通过实际页面与 composer 调用已配置的 996ai 模型完成验收，禁止用接口直调、内部 RPC 或脚本模拟替代用户页面操作
- 对话提示必须模拟真实用户：不得指定工具名、参数、内部协议、路由或调用方式，由模型自行理解并选择工具与交互
- 必须同时覆盖正向与反向/破坏性场景：流式输出中途停止、停止后继续/重试/反转、生成一半切换模型或会话、关闭重开、重复点击/并发提交、取消确认、空输入/超长输入/特殊字符、网络或权限异常等
- **CUA 验收必须先核实当前模型的多模态配置**：以实际接收截图的模型路由为准，检查该模型条目的“多模态模型”开关（`models.multimodalByModelId[entryId]`）及运行时 `supportsVision`；不得凭模型名称推断，也不得把界面上的“当前模型不支持图片输入”直接解释为模型厂商能力限制。**设置文件为 true、UI 不提示不支持都不等于本轮生效**：2026-12-30 实测重启/新会话后仍是 `images=0`，需在要跑的那条线程重新切一次，并核对本轮真实模型请求 `images>0` 才能计为多模态结果。未核实前，不得把截图理解、坐标点击或 CUA 流畅度问题归因于模型；验收记录必须写明模型、是否开启多模态、截图是否实际作为图片内容送入模型
- **CUA 增强插件验收要看实际工具面**：插件安装成功不等于模型可见；须确认它已装到 Yuna IDE 自己的 `userData/yuna-plugins` 且 active，同时核对严格验收最终白名单与 xdev `ESSENTIAL_TOOL_NAMES` 都放行该工具，日志看到 `official tools`、`prefilter tools`、`turn tools` 都出现它。验收记录写明真实调用的 `toolName` 分布；自然任务没有选择插件时，不得把 `cua` 的结果记成插件收益
- **插件“不主动选择”的判断必须包含 DSH Skill 链路**：DSH 的核心设计是模型依据已暴露工具 schema + `<available_skills>` 目录 + 按需 `skill` 加载的说明来选择，没有自动优先级/路由器；若验收预设拿掉了 `tool-skill`，插件贡献的 Skill 不在模型目录里，此时只能说明“只见 schema 时没选”，不能断言标准 DSH 或该插件不会被自然选择。即使目录可见，也需记录模型实际加载了哪个 Skill：同类的通用 Skill（如 `computer-use`）可能先被加载并引导到另一工具，此时应通过单一 provider、工具可见性裁剪或跨工具提示规则解决，而不是硬编码或反复堆提示词
- 每轮验收记录操作路径、真实模型请求、UI 状态与异常；测试数据、临时文件、后台进程和调试实例须清理
- 默认同一时刻只允许一个调试实例：启动前必须检查并清理目标 CDP/Inspector 端口与旧 electron/node 进程树；如需并行多个调试实例（主仓 / worktree），必须按「多实例端口隔离」为每个实例分配独立 `PORT`/`YUNA_DEBUG_*`，禁止共享端口导致代理/CDP/userData 串台
- 启停必须登记 PID、端口与进程数，结束按进程树清理并确认端口释放；除 codegraph/MCP 等既有常驻进程外，不得遗留任何 node/electron 后台程序

### dsh 插件实机测试规则（强制，历史事故）

> 背景：宿主门面 `createDshAgentFacade` 缺 `agent.inbox` 字段，用户机器上官方行包 `dsh-agent-instructions` 在 agent/pre-step 读 `agent.inbox.nextStep` 时抛 TypeError，plm-* 模型整轮流 1 秒内空停（零上游流量、无错误载荷）；本机 bench 因该行包未激活从未暴露，实机才炸。修复见 fc60382e5。

- **bench 行包激活面 ≠ 用户机器，门面契约面必须按官方源码全量补齐**：宿主门面/兼容层（`createDshAgentFacade` 等）新增或修改契约字段前，必须扫描全部官方行包（`node_modules/@deepseek-ai/*/lib/index.js`）对该契约的消费面（历史基线：10 个行包消费 `agent.inbox`、9 个消费 `session.surface`），按官方源码规范全量补齐（inbox 按 dsh-agent-loop 的 ReactLoopInbox 完整方法面），禁止只补 bench 当时踩到的字段
- **实机验证必须覆盖官方行包全激活场景**：bench 前先核对日志 `[cordis] bundle rows 未激活` 清单——未激活行包的代码路径在本机从未执行，其契约消费在 bench 上不可见；本机行包激活态与用户机器不一致时，bench 通过不能作为契约面完整的依据
- **瞬时空停的黄金诊断锚点**：模型轮次「1 秒内失败、零上游流量、无错误文本」时，禁止只凭单条错误行下结论；必须回传 ai.log 按 `turn.empty-stop` JSON 事件（provider/modelId/stopReason）与 `[cordis] event ... listener failed` 堆栈行逐条对照时间线；同一日志不同时间的错误可能属于无关线程（如另一直连网关的 400），需按 provider 与时间戳切分后再归因
- **官方行包消费面扫描脚本注意 PowerShell 5 兼容**：遍历 `node_modules/@deepseek-ai/*/lib/index.js` 全文正则统计时，禁用 `??` 运算符、三元表达式与 `$matches` 保留变量名，用 `ContainsKey` + 手动计数替代
- **用户机器诊断流程（固定五步）**：① 探测 userData 目录、插件清单、安装目录实体、Trae 凭据文件、运行态模型目录五项；② 用户复现后回传 ai.log；③ 按时间戳 + provider 关键词筛选最新错误段；④ 对照官方行包源码定位其消费的契约字段；⑤ 在宿主门面补齐对应契约面并附 jest 回归测试

**功能实现**

- 严禁 mock 功能，严禁占位实现，必须是切实可行的功能并集成到业务流程中而不是孤儿功能
- 需要进行方案生成时，根据 docs/ 下的方案文档，进行代码生成

## Never 规则

- Never 修改框架自动生成的目录
- Never 修改 dist/ 构建产物
- Never 在组件内使用 any 类型
- Never 使用内联样式
- Never 在渲染路径中执行耗时操作
- Never 在列表渲染中省略 key
- Never 硬编码敏感信息
- Never 在 renderer 源码或用户界面中出现 OMP / Oh My Pi 等内部引擎标识；统一使用业务名称，由 `pnpm run rules:check` 强制拦截
- Never 使用 `localhost` 域名访问本机服务：一律写 `127.0.0.1`（含 axios 基址、socket.io、SSE、媒体/文件 URL）。部分环境（DoH + IPv6 优先解析）下 `localhost` 主机名解析会挂起，导致全部 HTTP RPC 空等超时；由 `pnpm run rules:check`（`scripts/check-localhost-banned.mjs`）强制拦截，第三方约定地址须在脚本豁免名单登记理由
- Never 在渲染层对 nodeServer 建立按窗口常驻的 HTTP 长连接（`EventSource` / SSE / 长轮询流）：Chromium 同源 HTTP/1.1 连接上限 6 条且全窗口共享，多窗口场景会占满连接池导致全部接口 30s 后 canceled；流式推送一律改走 IPC（详见「进程通信」长连接与连接池条目）。由 `pnpm run rules:check`（`scripts/check-renderer-sse-banned.mjs`）强制拦截，会话期单例连接须在脚本豁免名单登记理由
- Never 让插件/扩展路由反代在整条请求路径任意位置匹配路由段，或在宿主命名空间（`/api` 等）上接管请求：插件注册同名首段会导致宿主接口整片 404（详见「进程通信 · 插件路由反代边界」）
- Never 修改 lock 文件
- Never force-push（严禁 `--force` / `-f` / `--force-with-lease`；远端历史只进不改，落后时 fetch + merge 后重推）
- Never 提交大文件（机械校验强制拦截）：任何 ≥50MB 的文件禁止进入提交（暂存区与待提交树均扫描）；构建产物（`.node`/`.exe`/`.dll` 等二进制）一律走 `.gitignore` + 打包期生成，禁止入库。违反由 `pnpm run rules:check`（scripts/check-large-files.mjs）与 pre-commit 强制拦截。背景：2026-12-19 有 142MB 的 Rust `.node` 构建产物经 stash 往返混入 vite 历史，Gitee 无限制静默收下，GitHub 因 100MB 上限拒收整段推送且无法在不改历史的前提下移除

## 用户规则

- 涉及依赖包存在问题，优先去依赖包对应的 issues 上检查是否有人提出问题或者提出解决方案
- dsh 插件问题参考 dsh 源码寻找修复方案；IDE 内核问题参考 omp 源码寻找修复方案，禁止未溯源先在本仓库打补丁
- 要求最大程度保证功能的正常性，不能因为修复问题，导致功能不可用
- 如果需要修改多处复用的和除本次修改外其他地方也在使用的函数或者组件，需要询问用户是否可以修改
- 参考项目与外部插件仅作参考，禁止修改其代码、配置或依赖；确需修改时必须先说明原因、范围与影响并询问用户，获得明确同意后方可执行
- 生成代码前，需要检查使用的代码工具和组件具体的用法，不要随意生成
- 称呼用户为 Sir
- 每次任务完成都需要组织智能体进行验收操作
- 运行指令需要确认当前运行指令能够正常退出，防止卡住输出
- commit 完成后，仅 main 和 ite 分支自动执行 git push all 推送；功能开发分支不自动推送
- 问题修复，禁止进行补丁式修复，尽可能从全面的角度进行解决
- 除特殊情况外，禁止使用 eslint 注释关闭 eslint 校验
- 只要用户提出总结方案，那就先分析、总结原因、提出多种方案和衍生方案、考虑多种解法，由用户决定后再进行代码修改
- 项目测试强制采用jest测试

## Commit 规范

- 格式：type(scope): description
- 类型：feat / fix / docs / style / refactor / test / chore
- 强制采用中文生成提交信息

## 开源脱敏规则

- 提交代码时，需要遵循开源规则，要求脱敏：禁止携带内部域名、内网 IP、账号密钥、私有接口地址、内部系统名称等敏感信息
- 参考其他代码库时，注释和代码风格需要脱敏：不得直接搬运带有公司/项目标识、内部约定或他人版权信息的注释、命名与实现，需改写为通用、可公开的表达
- 注释溯源禁令由 `pnpm run rules:check` 机械校验强制执行（详见「代码组织」注释溯源禁令条目），提交前必须确保校验通过

---

## Idea 工作流集成

> Idea 是项目规范引擎，基于 OpenSpec + Superpowers 双星工作流，提供阶段感知 guard、状态管理、子任务派发、变更归档等全流程支持。引擎源码位于 [ci/](./ci/)，CLI idea 已通过
> pm link 全局注册，终端直接使用。

### 可用命令

#### Skill 命令（Trae / Claude Code 对话中调用）

| 命令           | 作用                                          | 适用阶段 |
| -------------- | --------------------------------------------- | -------- |
| /idea          | 自动检测活跃变更并派发到对应子技能            | 所有阶段 |
| /idea-open     | 新建变更（proposal → design → tasks）         | open     |
| /idea-design   | 技术设计（brainstorming → Design Doc）        | design   |
| /idea-build    | 编码实现（plan → TDD → code）                 | build    |
| /idea-verify   | 验证与分支处理                                | verify   |
| /idea-archive  | 归档变更                                      | archive  |
| /idea-hotfix   | 线上 Bug 紧急修复（跳过 brainstorming）       | 快捷路径 |
| /idea-tweak    | 文案/样式小改动（跳过 brainstorming 和 plan） | 快捷路径 |
| /idea-solution | 纯技术方案输出（不涉及编码）                  | 快捷路径 |
| /idea-review   | 审查门禁运行目录创建                          | 审查     |

#### CLI 命令（终端直接调用 idea <command></command>）

| 命令                     | 作用                         |
| ------------------------ | ---------------------------- |
| idea init .              | 初始化/重新安装 Idea 工作流  |
| idea status              | 查看所有活跃变更及其阶段状态 |
| idea doctor              | 诊断 Idea 安装健康状况       |
| idea update              | 更新 Idea 技能文件至最新版本 |
| idea uninstall           | 卸载 Idea 技能、规则、hooks  |
| idea review<name></name> | 创建变更审查门禁运行目录     |
| idea knowledge           | 导出已归档的 Idea 知识       |

### 阶段防漂移

[.trae/rules/idea-phase-guard.md](.trae/rules/idea-phase-guard.md) 每轮注入，防止长上下文时遗忘 Idea 流程状态：

| 阶段   | 允许                                       | 禁止           |
| ------ | ------------------------------------------ | -------------- |
| open   | 创建 proposal/design/tasks，运行 guard     | 写源代码       |
| design | brainstorming，创建 Design Doc，运行 guard | 写源代码       |
| uild   | 写源代码、测试、执行计划                   | 跳过用户确认点 |
| erify  | 验证、branch handling                      | 跳过失败处理   |
| rchive | 确认归档、运行归档脚本                     | 写源代码       |

### 脚本工具

Idea 提供 Shell 脚本辅助状态管理（位于 .trae/skills/idea/scripts/）：

- idea-guard <name></name> <phase></phase> --apply — 阶段退出校验
- idea-state check <name></name> <phase></phase> --recover — 上下文压缩恢复
- idea-handoff <name></name> <phase></phase> --write — 阶段交接摘要

> 此阶段的关键操作必须通过以上脚本执行，禁止手工编辑 .pulse.yaml。

---

## 流程规范索引

> 以上为本文件保留的**核心编码规范**（始终加载）。以下流程类规则已拆分到 [docs/rules/](./docs/rules/README.md) 目录，按需引用，避免上下文臃肿。

| 规则领域   | 文档                                                                 | 何时引用                                                     |
| ---------- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| 需求与评审 | [docs/rules/requirements.md](./docs/rules/requirements.md)           | 撰写 proposal.md、需求评审、/spec Phase 0~1                  |
| 角色与治理 | [docs/rules/governance.md](./docs/rules/governance.md)               | 变更启动选治理模式、设计评审门控、/spec Phase 4              |
| 迭代管理   | [docs/rules/iteration.md](./docs/rules/iteration.md)                 | 新建变更目录、tasks.md 维护、变更回顾                        |
| 开发流程   | [docs/rules/development.md](./docs/rules/development.md)             | 子任务启动开发、测试编写（核心文件必须有测试）、ide yuna 调试与上下文缓存验证、判定轻量变更 hotfix/tweak/solution |
| 分支管理   | [docs/rules/branch.md](./docs/rules/branch.md)                       | 创建分支、PR 合并、文档快照                                  |
| 评审与验收 | [docs/rules/review-acceptance.md](./docs/rules/review-acceptance.md) | 提交 PR、代码审查、功能验收、登记技术债、DoD                 |
| 文档治理   | [docs/rules/doc-governance.md](./docs/rules/doc-governance.md)       | CI 校验、文档完整性检查、归档/状态查询命令、.pulse.yaml      |
| 团队协作   | [docs/rules/team-onboarding.md](./docs/rules/team-onboarding.md)     | 新人 onboarding、双平台推送配置、Husky 门控                  |
| 文档模板   | [docs/rules/templates/](./docs/rules/templates/)                     | 新建变更文档时复制使用（proposal/tasks/tech-debt 等）        |

**防复发校验**：pnpm run rules:check 确保流程规则只在 docs/rules/ 维护，禁止在 IDE 私有目录（.trae/rules/、.claude/rules/、.cursor/rules/）重复新增。
