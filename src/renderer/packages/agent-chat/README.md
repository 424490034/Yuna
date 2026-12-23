# @yuan-platform/agent-chat

独立 AI 对话组件包：从 IDE 编辑器右侧对话面板抽出，自带运行时数据层、主题与 i18n。

## 用法

```tsx
import { AgentChatWidget } from '../../../packages/agent-chat/src';

// 完整组件：外部只需传 workspace + surface
<AgentChatWidget workspace={workspaceRoot} surface="sidebar" />

// 终端抽屉场景：adapter 提供会话域上下文
<AgentChatWidget
  workspace={cwd}
  surface="terminal"
  adapter={{
    threadScope: () => ({ featureType: 'terminal', featureContext: { cwd, mode, sessionKey } }),
  }}
  slots={{ senderPrefix: modeSelector }}
/>

// headless 形态：需要深度定制时自行组装 AgentChatPanel
const runtime = useAgentChatRuntime({ workspace: workspaceRoot, surface: 'ide', adapter });
<AgentChatPanel {...runtime.panelProps} layout="editor-rail" />
```

## 对外契约

- `workspace: string | null`：工作区根，决定会话归属；同一 workspace 的全部 surface 共享同一套会话。
- `surface: 'sidebar' | 'ide' | 'terminal' | 'browser'`：使用端，决定缺省形态（`full`/`compact`）、缺省会话语义域（`app`/`terminal`/`browser`）与缺省能力。
- `variant?: 'full' | 'compact'`：显式覆盖 surface 缺省形态。`full` 内置左侧会话列表。
- `adapter?: AgentChatHostAdapter`：宿主能力注入（均可缺省）：`openFile` / `runCommand` / `notify` / `threadScope` / `onThreadChange`。
- `slots`: `headerExtra` / `senderPrefix` / `aboveMessages` / `footer`。
- `colorScheme?: 'light' | 'dark'`：缺省读取宿主根元素 `data-color-scheme` 并跟随变化。

## 目录

```
src/
├── index.ts          唯一对外门面
├── types/surface.ts  对外类型（surface / adapter / slots / widget props）
├── theme/            作用域主题（.yuna-scope、UI 风格、明暗）；自持 i18n 在 i18n/
├── runtime/          对外运行时 hook（useAgentChatRuntime、surfaces、envelopeShell）
│                     + 由主窗口嵌入运行时迁入的会话/流式/审批/模型/输入区 hooks
├── components/       面板 UI（AgentChatPanel + 消息流 + Composer + 工具卡）
├── hooks/ utils/ types/ i18n/ styles/ … 随面板闭包迁入的内部实现
├── widget/           AgentChatWidget 与 full 布局
├── vendor/           闭包内 IDE 共享常量/请求工具等镜像副本
└── __tests__/        新模块测试
```

## 说明

- 包位于 `src/renderer/packages/agent-chat`，随 renderer 的 tsconfig / vite 一同编译，无独立构建步骤。
- `scripts/agent-chat/copy-closure.mjs` 是阶段 A 的闭包复制脚本（IDE 切换完成后不再需要）。
