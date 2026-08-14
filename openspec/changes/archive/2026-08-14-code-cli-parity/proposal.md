# code-cli-parity — 产品需求提案（proposal）

> 目标：将 `TraceSettings` 的「编码 CLI」功能从简化骨架补齐为对齐 cherry-studio 原版 CodeCliPage 的产品级能力。
> 范围约束：features/ai + aiRuntime 体系内完成；模型数据经共用模型选择器通道获取（openclaw 的 store/service 作为模型供应商数据源，保留现有 import 方式）；OpenClaw CLI 条目不补；无 i18n。

## 一、需求背景

yuan-platform 的 `TraceSettings` 页存在「编码 CLI」tab，当前实现（`CodeCliSettings.tsx` + `server/ai/codeCli.ts` + `store/ai/codeCli.ts`）仅覆盖 3 个工具（Claude Code / Codex / OpenCode），且存在硬伤：

1. **假安装**：`installToolHandler` 中 npm 安装失败仅 `console.warn`，随后仍把状态标记为 `installed` 并硬编码 `version: '1.0.0'` —— 用户会看到一个"已安装"但实际不可用的工具。
2. **脱敏违规**：`buildCodexConfig` / `buildOpenCodeConfig` 硬编码 `providerName = 'yuan-platform'`，bat 标题写 `Yuan Platform`，违反 AGENTS.md 开源脱敏规则。
3. **假文件夹选择**：`LaunchDialog` 的 `handleSelectFolder` 仅提示手动输入，项目已有可用的 `dialog:open` IPC。
4. **API 空转**：`useResolveProvider` / `useWriteCodeCliConfig` / `useCheckCodeCliVersion` 三个 hook 及对应后端 handler 均未接入 UI。
5. **能力缺口**：仅 Windows 启动、无版本检测/升级、无 provider 兼容性过滤、无多 provider 配置、无工具参数配置、无 raw 配置编辑、无配置写入事务安全。

对照 cherry-studio 原版 CodeCliPage（10 工具、per-tool 多 provider、版本管理、三平台启动、事务写入、配置编辑面板），yuan 仅完成约 15% 能力。

目标用户：需要在本平台直接安装、配置、启动各类编码 CLI（Claude Code / Codex / OpenCode / Gemini CLI / Qwen Code / Kimi Code / Qoder CLI / GitHub Copilot CLI / Pi）并将其接入已配置模型供应商的开发用户。

## 二、用户故事

```
作为 平台用户
我想要 在 TraceSettings 中安装、配置、启动 9 种编码 CLI 工具，并选择已配置的模型供应商直接写入 CLI 配置
以便 无需手工编辑 CLI 配置文件即可在常用终端中调用编码助手，且模型走平台已配置的供应商
```

### 验收标准（AC）

- [ ] 场景：安装工具
      前提：进入 TraceSettings → 编码 CLI
      当：点击某个工具（如 Claude Code）的「安装」
      那么：执行真实 npm 全局安装，安装成功显示真实版本号；安装失败显示明确错误且状态保持 `not-installed`，绝不显示假版本
- [ ] 场景：绑定模型供应商
      前提：工具已安装
      当：从共用模型选择器选择已配置模型（provider + model）
      那么：per-tool 保存 providerId/modelId，后端解析 apiKey/baseUrl 后按工具格式写入 CLI 配置文件
- [ ] 场景：跨平台启动
      前提：工具已安装且已选配置
      当：点击「启动」，选择工作目录与终端
      那么：在 macOS（iTerm/Terminal/kitty 等）、Windows（cmd/pwsh/wt/wsl）、Linux（gnome-terminal/konsole/kitty/xterm 等）正确唤起终端并运行工具，工作目录正确、中文不乱码
- [ ] 场景：版本管理
      前提：工具已安装
      当：查看工具状态
      那么：显示真实当前版本与最新版本；有新版时提供「升级」按钮，升级成功后版本号刷新
- [ ] 场景：配置编辑
      前提：工具已安装
      当：打开配置编辑面板
      那么：可增删多个 provider 配置、切换当前生效配置、编辑工具参数（raw 配置），写入采用事务式（快照 + 失败回滚）
- [ ] 场景：配置写入失败
      前提：CLI 配置文件被占用或路径异常
      当：执行写配置
      那么：不破坏原文件（先写临时文件原子替换），失败回滚并提示错误
- [ ] 场景：provider-less 工具（Qoder / Copilot）
      前提：工具已安装
      当：查看配置
      那么：不提供模型选择，展示「请在该 CLI 内手动登录」引导（yuan 无 OAuth 体系）

## 三、需求追问

### 3.1 输入边界

- 用户可能的异常输入有哪些？→ 工作目录不存在、模型未选、provider 无 apiKey、CLI 可执行文件未找到、终端应用未安装。全部需有明确中文错误提示。
- 空数据/超大数据如何处理？→ 未选模型时禁止启动并提示；配置文件内容为工具生成的固定结构，无超大输入场景。

### 3.2 输出格式

- 成功输出的数据结构是什么？→ 安装/升级返回 `{ ok, version }`；写配置返回 `{ success, message }`；终端列表返回 `TerminalInfo[]`（id/name）；启动返回 `{ success, message }`。
- 失败时的错误码和提示是什么？→ 无 HTTP 错误码体系，统一 `{ success: false, message: '中文说明' }`。

### 3.3 并发与竞态

- 多用户/多窗口同时操作会冲突吗？→ 配置写入集中在主进程，同一工具配置写入通过写队列串行化（对齐原版 useCodeCli writeQueue 思路）；CLI 配置文件写入采用临时文件原子替换 + 互斥，避免竞态。
- 是否需要防重/幂等？→ 安装/升级按钮请求期间强制 loading 并禁用（AGENTS.md Loading 强制规则）；保存配置走队列防覆盖。

### 3.4 依赖与影响

- 依赖哪些外部接口/模块？它们稳定吗？→ 模型供应商数据依赖 openclaw 的 provider store/service（保留现有 import，作为共用模型供应商数据源）；内置 node.exe + npm（已随包分发）；CLI 各 npm 包（公开第三方包）。openclaw provider 接口为本仓库内模块，稳定。
- 会影响哪些现有功能？→ 仅重构 TraceSettings 的编码 CLI tab；`CodeCliSettings.tsx` 被替换为新的 `CodeCliPanel`；`shared/types/codeCli.ts` 与 `store/ai/codeCli.ts` 类型/存储结构升级（向后兼容处理：旧 store 单行结构迁移）。

### 3.5 降级方案

- 外部依赖不可用时如何降级？→ npm 不可用时提示安装失败且不假标成功；终端检测失败时仅提供兜底终端（cmd / system default）；模型供应商解析失败时提示在模型选择处配置。
- 是否需要 feature flag 灰度？→ 不需要，功能在设置页内，低风险。

## 四、需求优先级

| 优先级 | 定义 | 响应时效 |
| ------ | ---- | -------- |
| P0     | 阻断性 | 4小时内 |
| P1     | 核心   | 本迭代 |
| P2     | 重要   | 下迭代 |
| P3     | 锦上添花 | 待排期 |

> 本次需求优先级：**P1**

P0（修复硬伤，纳入本变更必做）：假安装、脱敏违规、假文件夹选择。
P1（对齐原版核心）：9 工具覆盖、per-tool 多 provider、真实版本/升级、三平台启动、事务写入、配置编辑面板。

## 五、需求评审记录

```
### 需求评审记录
- **评审日期**：2026-08-12
- **参与人员**：用户 + AI
- **评审结果**：有条件通过
- **遗留问题**：
  - [ ] Qoder / Copilot 两个 provider-less 工具在无 OAuth 体系下的接入方式（已决策：引导 CLI 内手动登录）
  - [ ] 安装机制确认采用 npm 全局安装 + 真实版本检测（已决策）
- **备注**：变更命名 code-cli-parity；issue_id 无（null，story）；三平台全补；无 i18n；OpenClaw 条目不补。
```
