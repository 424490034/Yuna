# 面板 import 闭包与副作用基线

> 生成命令：`pnpm exec tsx scripts/ai-retirement/scanPanelImports.ts`（递归上限 2000）
> 扫描入口：`panelEntry.ts`（门面）与 `AgentChatPanel.tsx`（组件本体）；两节分别统计，结论按入口分别记录。

## 1. 分类口径

| 分类 | 判定范围 | 验收要求 |
| --- | --- | --- |
| `io` | `ipcRenderer.once/on/invokeMessage`、`axios.create`、`interceptors.*`、`nodeServer` 请求、文件/网络 I/O | **必须为 0** |
| `accepted-global` | `loader.config`、`installMonacoEnvironment`、monaco 主题注册、`globalThis.__yunaI18nContext` / `__yunaMonacoLoaderConfigured` 写入 | 允许存在，需列文件与次数 |
| `review` | 未命中白名单的 window/document/global 注册或未知模块初始化 | 目标 0，出现需人工复核 |

> 口径依据：`docs/ai-yuna-replacement/design.md` 决策 9。模块加载期普通调用（`memo` / `styled` / `define*` 等）不计入真实副作用；`defineTheme` 参数中的纯函数调用仅用于取参，不作为独立副作用计数。

## 2. 入口 A：`src/renderer/packages/ide/src/features/yuna/panelEntry.ts`

| 指标 | 数值 |
| --- | --- |
| 闭包文件数 | 234 |
| io 类副作用（必须为 0） | 0 ✅ |
| accepted-global 副作用 | 6 |
| review 未归类副作用 | 0 |
| CSS import 数 | 0 |
| module-load-calls 文件数 / 调用数 | 37 / 85 |
| context 数 | 7 |
| 外部包数 | 37 |

### io 类清单

无 io 类副作用 ✅

### accepted-global 清单

| 文件 | 行号 | 类型 | callee |
| --- | --- | --- | --- |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | 23 | accepted-global-write | - |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 21 | library-config | `loader.config` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 22 | accepted-global-write | - |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 114 | theme-register | `monaco.editor.defineTheme` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 115 | theme-register | `monaco.editor.defineTheme` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | 92 | module-init | `installMonacoEnvironment` |

### accepted-global 按文件统计

| 文件 | 次数 |
| --- | --- |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 4 |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | 1 |

### review 未归类清单

无未归类副作用 ✅

## 3. 入口 B：`src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx`

| 指标 | 数值 |
| --- | --- |
| 闭包文件数 | 228 |
| io 类副作用（必须为 0） | 0 ✅ |
| accepted-global 副作用 | 6 |
| review 未归类副作用 | 0 |
| CSS import 数 | 0 |
| module-load-calls 文件数 / 调用数 | 35 / 83 |
| context 数 | 7 |
| 外部包数 | 37 |

### io 类清单

无 io 类副作用 ✅

### accepted-global 清单

| 文件 | 行号 | 类型 | callee |
| --- | --- | --- | --- |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | 23 | accepted-global-write | - |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 21 | library-config | `loader.config` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 22 | accepted-global-write | - |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 114 | theme-register | `monaco.editor.defineTheme` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 115 | theme-register | `monaco.editor.defineTheme` |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | 92 | module-init | `installMonacoEnvironment` |

### accepted-global 按文件统计

| 文件 | 次数 |
| --- | --- |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoSetup.ts` | 4 |
| `src/renderer/packages/ide/src/features/yuna/i18n/I18nContext.tsx` | 1 |
| `src/renderer/packages/ide/src/features/yuna/utils/monacoEnvironment.ts` | 1 |

### review 未归类清单

无未归类副作用 ✅

## 4. 与决策 9 验收逐条对照

| 验收项 | 结果 | 说明 |
| --- | --- | --- |
| 两个入口扫描 io 类为 0 | ✅ | io=0 |
| `setupAxios` / `backendReady` 不再产生真实副作用 | ✅ | 命中 0 处；两文件仍在闭包内但加载期已惰性化 |
| Monaco 与 I18n 副作用归入 accepted-global | ✅ | 每入口 accepted-global=6 / 6，review=0；nested-call 纯函数参数不计入 |
| Jest 静态断言（scan + 分类） | ✅ | `panelEntry.sideEffects.test.ts` |
| Jest 窄口径动态断言（backendReady / setupAxios） | ✅ | 无 IPC、无 axios.create |
| Jest 整闭包动态断言（require panelEntry） | 待办（ts-jest 无法导入完整闭包） | 需构建产物或独立 ESM 测试环境 |
| IDE 手动启动回归 | 待办 | 需人工启动 IDE 验证面板行为不变 |

## 5. 结论

- 两入口 io 类副作用各为 0 / 0 处，当前均符合「必须为 0」的验收要求。
- accepted-global 每入口 6 / 6 处，来源为同一批文件（Monaco loader/主题注册与 I18n 全局单例）；跨入口相加会重复计数，不代表独立副作用数量。
- review 未归类每入口 0 / 0 处。
- `setupAxios` / `backendReady` 仍在 import 闭包内，但模块加载期未观察到 axios 实例创建或 IPC 注册，依赖已切换为调用时惰性初始化。
