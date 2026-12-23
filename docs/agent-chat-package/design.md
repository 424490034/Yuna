# 独立 AI 对话组件包（agent-chat）设计

> 日期：2026-12-23
> 状态：待 Sir 审阅
> 关联文档：`docs/ai-yuna-replacement/`（前置方案：主应用 AI 面板统一到 yuna，P0-P3 已落地）

## 1. 背景与问题

「IDE 编辑器右侧 AI 对话」当前深度耦合在 IDE 包内，无法被其他环境复用：

| 问题 | 现状 |
|---|---|
| 组件与数据层耦合 | `AgentChatPanel.tsx`（4194 行，120+ props）的全部状态由 `AppMainWorkspace.tsx`（11262 行）组装，数据 hooks（`useStreamingChat` / `useThreads` / `sideConversationChat`）留在 IDE 包内 |
| 主窗口重复适配 | 主窗口 3 个入口（终端抽屉 / 壁纸抽屉 / Edge 侧栏，当前分支无 OperatingFloor）虽经 `panelEntry.ts` 直连 IDE 包组件，但各自维护 envelope 包装 + embedded chat hooks 适配层（`features/ai/yunaPanel` 53 文件 + `edgeElectron/AiSidebar` 29 文件等），每接一个入口重复开发一遍 |
| 会话能力缺口 | 主窗口侧边栏等新接入方要获得「会话列表 + 对话流」完整体验，需自行组装线程管理 |

## 2. 目标

1. 新建独立包 `src/renderer/packages/agent-chat`（与 `ide` / `osa` 平级），导出**自持数据层的完整对话组件**，外部接入只需传 `workspace` + `surface`（+可选 adapter/slots）。
2. 分层导出：`AgentChatWidget`（完整组件，内置 Runtime）+ `useAgentChatRuntime`（headless hook，供深度定制）+ `AgentChatPanel`（纯 UI）。
3. IDE 三处使用点（agent 三栏 / 编辑器右栏 / 侧边对话）与主窗口 4 个存量入口全部切换到新包，删除旧实现与各入口适配层。
4. 同一 workspace 的会话线程全 surface 共享（一处新建/发送，其他 surface 实时可见）。

### Non-Goals

- 不改主进程线程存储 / chat 流广播协议（现有 workspace 维度 + `threadsChanged` 广播已满足共享语义）。
- 不动 yuna 非 chat 功能（编辑器 / 终端 / SCM / 调试等）。
- 不做会话历史数据迁移（现有数据即共享数据）。
- IDE 侧 `voice-discussion`、team 面板首期不纳入组件包（仅复制其依赖的基础渲染件）。
- 不改变现有会话/审批/plan 等业务语义，纯结构抽离与接入方式收敛。

## 3. 已确认设计决策（与 Sir 逐项确认）

| # | 决策项 | 结论 |
|---|---|---|
| 1 | 抽离深度 | 两层都要：UI + Runtime 分层导出（Widget 内置 Runtime 开箱即用，headless hook 供深度定制） |
| 2 | 组件落位 | 新建独立 `packages/agent-chat` 包（零 workspace 内依赖，未来可抽 npm 包） |
| 3 | surface 枚举 | 四类：`sidebar` / `ide` / `terminal` / `browser`，差异 = 布局密度/默认能力 + 宿主回调注入 |
| 4 | 会话归属 | 同一 workspace 共享同一套会话列表，全 surface 实时同步 |
| 5 | 宿主契约 | 能力接口注入 `AgentChatHostAdapter`（5-8 个可缺省方法，surface 默认实现 + 使用方逐项覆写）；IPC/nodeServer 通信组件内置 |
| 6 | 迁移策略 | 复制 → IDE 切换 → 删旧；切换前双轨并行，可回退 |
| 7 | 组件范围 | 双形态：`full`（内置会话列表，sidebar 默认）/ `compact`（仅对话流，其余默认） |
| 8 | 主题 | 组件自持独立主题：`--void-*` token 明暗两套常量 + styled-components ThemeProvider，与两环境主题体系均解耦 |
| 9 | 存量入口 | 主窗口 3 个存量入口（终端抽屉/壁纸抽屉/Edge 侧栏）同步切换到新包，删除各自适配层；主窗口侧边栏作为新接入方用 `README` 示例接入 |
| 10 | Runtime 模式 | headless hook（`useAgentChatRuntime`）内聚全部状态，内部组装 panelProps；与现有 streamingStore/composerStore 外部 store 模式一致 |
| 11 | 开发环境 | 独立 git worktree 中开发调试（Sir 指定；仓库规范：dev 实例与源码编辑物理隔离） |

## 4. 对外 API（唯一门面 `index.ts`）

```ts
/** 使用端枚举 */
export type AgentChatSurface = 'sidebar' | 'ide' | 'terminal' | 'browser';

/** 宿主能力接口：均可缺省，组件按 surface 提供默认实现，使用方逐项覆写 */
export interface AgentChatHostAdapter {
  /** 打开工作区文件（缺省按 surface 走默认实现） */
  openFile?(rel: string, lineRange?: { start: number; end?: number }): void;
  /** 执行命令（缺省 terminal:execLine） */
  runCommand?(cmd: string): void;
  /** 轻提示（缺省组件内 message 提示） */
  notify?(msg: { type: 'info' | 'error'; text: string }): void;
  /** 会话域上下文（覆盖 surface 默认 featureType/featureContext；逐轮发送时实时取值） */
  threadScope?(): { featureType?: 'app' | 'terminal' | 'wallpaper' | 'browser'; featureContext?: Record<string, unknown> };
  /** 会话切换回调（宿主联动用） */
  onThreadChange?(threadId: string | null): void;
}

export interface AgentChatWidgetProps {
  /** 工作区根（决定会话归属） */
  workspace: string | null;
  surface: AgentChatSurface;
  /** full=内置会话列表（sidebar 默认）；compact=仅对话流（其余默认） */
  variant?: 'full' | 'compact';
  adapter?: AgentChatHostAdapter;
  /** 沿用已落地的 4 插槽契约 */
  slots?: { headerExtra?: ReactNode; senderPrefix?: ReactNode; aboveMessages?: ReactNode; footer?: ReactNode };
  /** 明暗方案；缺省继承宿主 data-color-scheme，宿主切换时跟随 */
  colorScheme?: 'light' | 'dark';
  /** 初始会话 id（缺省取 workspace 最近会话） */
  initialThreadId?: string;
}

/** 完整组件：内部调用 useAgentChatRuntime */
export declare const AgentChatWidget: React.FC<AgentChatWidgetProps>;

/** headless：返回组装好的面板 props 与会话列表 props */
export declare function useAgentChatRuntime(params: RuntimeParams): {
  panelProps: AgentChatPanelProps;   // 直接喂 AgentChatPanel
  threadsProps: AgentThreadsProps;   // 喂会话列表（full 形态内部已接）
  state: RuntimeState;               // 只读快照（当前线程/流式/审批态等）
  actions: RuntimeActions;           // newThread / selectThread / send / abort ...
};

/** 纯 UI 与配套导出 */
export { AgentChatPanel, AgentThreadsPanel, ChatMarkdown, ... };
export type { AgentChatPanelProps, ChatMessage, ThreadInfo, ... };
```

## 5. 包结构

```
packages/agent-chat/
├── package.json / README.md         # 包元信息与用法说明（随 renderer 的 tsconfig/vite 编译）
├── src/
│   ├── index.ts                     # 唯一门面（上述 API）
│   ├── types/surface.ts             # Surface / HostAdapter / Slots / Widget Props（对外）
│   ├── runtime/
│   │   ├── useAgentChatRuntime.ts   # 对外 headless：整合线程/流式/审批/模型/输入区，产出 panelProps
│   │   ├── surfaces.ts              # 4 类 surface 默认能力与差异矩阵
│   │   ├── envelopeShell.ts         # adapter.threadScope → featureType/featureContext 信封注入
│   │   ├── useYunaEmbeddedChat.ts / useYunaEmbeddedSession.ts / useYunaEmbeddedThreads.ts
│   │   │                            # 自 features/ai/yunaPanel 迁入的嵌入运行时
│   │   └── useYunaPanelProps.ts / useYunaComposerProps.ts / modelBridge*.ts / …
│   ├── widget/                      # AgentChatWidget（主题+i18n+运行时）+ full 布局
│   ├── components/                  # 面板 UI：AgentChatPanel + 消息流 + ChatComposer + ~40 工具卡
│   ├── hooks/ utils/ types/ i18n/ styles/ …
│   │                                # 随 yuna 面板 import 闭包迁入的内部实现（相对路径保持原样）
│   ├── theme/                       # AgentChatScope：.yuna-scope 根、data-ui-style、data-color-scheme
│   └── vendor/                      # 闭包内 IDE 共享常量/请求工具等镜像副本
└── __tests__/（各子目录下）         # 新模块 jest 测试
```

> 实施时以实际目录为准：原 `ui/` 对应 `components/`；`theme/` 为作用域主题；`runtime/` 含迁入的嵌入运行时 hooks；i18n 仍在 `i18n/` 且 Provider 自持。

## 6. Runtime 架构

```
useAgentChatRuntime({ workspace, surface, adapter, variant })
  ├─ threads       → useThreads（列表/新建/切换/删除/置顶，workspace 维度；threadsChanged 广播同步）
  ├─ stream        → useStreamingChat + Controls + Subscription
  │                  （发送/中止/续聊/编辑重发；chat 流事件按 threadId 写入 store）
  ├─ interactions  → 工具审批 / planQuestion / userInput / mistakeLimit / firstChunkGate / wizard
  ├─ composer      → composerStore + 附件/知识库/技能/模型选择/斜杠命令
  ├─ adapter 合并  → surface 默认能力 ← 覆写 ← 使用方 adapter（逐方法合并，闭包经 ref 保持稳定）
  └─ 返回 { panelProps, threadsProps, state, actions }
```

- `panelProps` 等价现 `useAgentChatPanelProps` 的产物（分组 memo 化），`AgentChatPanel` 本体签名不变——IDE 切换时 UI 组件零改动。
- 现状 AppMainWorkspace 中分散的对话状态（约数十个 useState 与回调）收编进 runtime；IDE 切换后 `AppMainWorkspace.tsx` 预计瘦身数千行。
- 会话共享语义：线程列表与消息流按 `workspace` 维度存取（现有主进程协议不变）；跨 surface 同步依赖现有 `subscribeThreadsChanged` + `subscribeChat` 广播，无新增主进程通道。

## 7. Surface 差异矩阵（含 featureType 映射修正）

主进程白名单：`FeatureType = 'app' | 'terminal' | 'wallpaper' | 'browser'`（`featureEnvelope.ts`；`edge` 非法，Edge 侧栏现用 `browser` 域）。

| surface | variant 默认 | openFile 默认 | runCommand 默认 | threadScope 默认（featureType） |
|---|---|---|---|---|
| `sidebar` | full | notify 降级提示（宿主可覆写为主窗口内建查看/打开方式） | terminal:execLine | `app` |
| `ide` | compact | IDE 编辑器 tab | terminal:execLine | 缺省（走主进程回落 `app`，IDE agent 域现状不变） |
| `terminal` | compact | notify 降级提示 | terminal:execLine | `terminal` + featureContext（cwd / terminalTitle / sessionKey / mode） |
| `browser` | compact | notify 降级提示 | notify 降级提示 | `browser` + featureContext（url / title） |

**壁纸抽屉承接方式**（不扩 surface 枚举）：`surface="sidebar"` + `variant="compact"` + `adapter.threadScope = () => ({ featureType: 'wallpaper', ... })` + `slots.aboveMessages` 快捷指令——即现 P1-6 envelope 的适配层等价物，改由 adapter 承载。

## 8. 主题与 i18n

- 主题：组件自持 `--void-*` 全套 token（明/暗两套常量，取值对齐 yuna styles/index.css 与 theme-dark/light），由包内 styled-components ThemeProvider 注入；组件内禁硬编码色值；`colorScheme` 缺省读宿主根元素 `data-color-scheme`，宿主切换经 MutationObserver 跟随。
- i18n：自持 Provider + zh/en 资源（对话相关命名空间），实例独立于 IDE 全局单例——消除 `panel-import-closure.md` 中 `__yunaI18nContext` accepted-global 项。
- antd 弹层：包内统一 `getPopupContainer` 指向组件根容器（沿用 P1-12 结论），避免 portal 逃逸与跨窗口遮挡。
- Monaco 依赖：AgentChatPanel 闭包中的 monacoSetup（代码块高亮）保留幂等守卫原样迁移（accepted-global，多实例安全）。

## 9. 迁移计划（复制 → 切换 → 删旧，四阶段）

> 全程在独立 git worktree 中开发与调试（多实例端口隔离按 `docs/rules/development.md` §三·2）。

| 阶段 | 内容 | 验收 |
|---|---|---|
| **A 建包** | `packages/agent-chat` 落地：ui/theme/i18n/ipc 复制 + runtime 收编（对话状态从 AppMainWorkspace 抽进 useAgentChatRuntime）+ surface 默认能力 + 门面导出 | 新包自身 jest 全绿；worktree 实例独立可运行 |
| **B IDE 切换** | AppMainWorkspace / 编辑器 rail / 侧边对话 / AgentLeftSidebar·CenterColumn 切 import 新包；`panelEntry.ts` 同步收缩为纯 re-export 门面（兼容未知引用）；删除 IDE 内旧 panel 组件树与对话数据 hooks（双轨并行期旧文件保留，切换验证后删除） | IDE 既有 207 套件迁移后全绿；agent 三栏 + editor 布局 + 侧边对话实机回归 |
| **C 主窗口入口切换** | TerminalAiDrawer / WallpaperAiDrawer / Edge AiSidebar（当前分支无 OperatingFloor）改为 `AgentChatWidget + adapter + slots` 注入；删除各自 envelope/embedded hooks 适配层（yunaPanel / AiSidebar 内 100+ 文件收敛） | 3 入口实机验收：发送/流式/审批/模型选择/快捷指令/上下文绑定/跨 surface 会话同步 |
| **D 收尾** | `panelEntry.ts` 在 B 阶段已收缩为纯 re-export 门面（兼容未知引用）；D 阶段用 grep 确认主应用侧引用归零后删除门面并摘除深链检查中的对应登记 | rules:check / lint / typecheck / check:fast 通过 |

每阶段独立 commit（`feat(agent-chat): ...` 中文提交信息）；阶段间可回退（B/C 切换 commit 独立于复制 commit）。

## 10. 错误处理

- `window.yunaShell` 缺失（纯浏览器/mock 环境）：组件降级为静态展示 + 顶部提示条，不白屏（沿用 IDE mock 范式）。
- 发送/流式失败：沿用 AgentErrorBanner / 失败态气泡 + 重试入口（P1-13 已落地的语义）。
- 流订阅：卸载时 unsubscribe；同窗口多实例共享模块级 store，订阅幂等（同一事件多消费者安全）。
- adapter 方法抛错：按能力项 try/catch 收敛为 `notify` 错误提示，不中断对话流。
- 审批卡跨轮保留、Stop 可用性、队列竞态等既有回归场景纳入新包测试集。

## 11. 测试策略（核心逻辑强制 jest）

| 层 | 覆盖 |
|---|---|
| runtime hooks | 迁移 useStreamingChat / useThreads / useAgentChatPanelProps 既有全部测试到新包并保持全绿 |
| surface 矩阵 | 表驱动：4 surface × 默认能力（openFile/runCommand/threadScope）× adapter 覆写优先级 |
| 双形态 | full 含会话列表 / compact 不含；variant 显式值与 surface 默认值组合断言 |
| adapter 合并 | 逐方法合并语义、缺省降级、闭包稳定性（不因 adapter 对象重建导致 props 失效） |
| 主题 | 明暗两套 token 快照；组件源码禁硬编码色值静态断言 |
| UI 组件 | 不强制单测，按实机验收驱动（IDE 双布局 + 主窗口 4 入口 + 侧边对话） |

## 12. 风险与对策

| 风险 | 对策 |
|---|---|
| 复制期双轨并存拉长 | 阶段 A/B 同一分支连续完成，复制 commit 与删旧 commit 相邻 |
| store 单例与 IDE 旧 store 冲突（切换窗口期） | IDE 切换为整批 import 替换，不出现新旧 store 同窗口混用 |
| antd 弹层跨作用域 | 包内统一 getPopupContainer + 明暗双主题实机核对（仓库视觉规范） |
| worktree 调试与主仓编辑冲突 | 全程 worktree 隔离；调试结束 `git worktree remove` 清理 |
| `any`/超 250 行文件回流 | 门面导出类型全显式；runtime 组装函数按单一职责拆文件 |
