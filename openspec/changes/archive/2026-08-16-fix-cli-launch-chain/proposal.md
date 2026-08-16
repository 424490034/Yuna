# Proposal: fix-cli-launch-chain

## Why

深度对比检测出编码 CLI launch 链路存在 4 条断链/降级（对齐外部最佳实践）：

1. **P1-1 launch 懒安装缺失**：`launchToolHandler` 不探测可用性、不安装。用户未装 CLI 直接点"启动"→ 终端报"不是内部或外部命令"，且无任何引导。UI 只有手动安装按钮，链路断裂。
2. **P1-3 当前连接对账缺失**：配置文件被用户手改或外部工具改写后，面板无任何感知。用户以为在用所选 provider，实际磁盘配置连的是别家（安全隐患+调试困难）。
3. **P1-4 checkClaudeLogin 缺失**：Claude 卡片无法显示 OAuth 登录状态，用户不知道当前是 token 模式还是已登录状态。
4. **P2-1 模型级端点过滤降级**：模型选择器只按账户级 apiProtocol 过滤，不校验模型自身能力，账户目录下错配协议的模型会出现在不该出现的工具里。

## What Changes

### 1. launch 懒安装（主进程 `server/ai/codeCli/`）

- `launch.ts`：launch 前探测 `getInstalledVersion`，未装 → `runPackageInstall(preset)` → 装完再拉起；探测失败但 store 状态为 installed → 直接拉起（不阻塞）
- `handlers.ts`：install-tool / upgrade-tool 响应补充 `status` 与 `message` 字段（前端 loading 反馈已有，补充字段对齐）

### 2. 连接对账（主进程 + 渲染层）

- 新增 `server/ai/codeCli/connectionAudit.ts`：`extractCliConnection(toolId)` 读盘 → 按 CLI 解析 baseUrl/model → 与当前所选 provider/model 比对 → 返回 `{ matches, current, onDisk }`；网关合成地址（`providerId:model` / `providerId:model@yuan`）参与比对
- 路由 `CodeCliGetConnection` 新增，挂到 `router/ai/codeCli.ts` + `consts/router.ts`
- 渲染层 `CodeCli` hooks 新增 `useCliConnectionAudit`：ConfigEditPanel 挂载时拉取，`matches=false` 时展示警示条"当前磁盘配置与所选服务商不一致"

### 3. checkClaudeLogin（主进程）

- 新增 `aiRuntime/codeCli/claudeLogin.ts`：探测 `~/.claude/.credentials.json` 存在性 + macOS Keychain（`security find-generic-password -s "Claude Code-credentials"`）只读探测，返回 `{ loggedIn: boolean, source: 'keychain' | 'file' | 'none' }`，不读内容不取值
- 路由 `CodeCliCheckClaudeLogin` 新增
- 渲染层 Claude 卡片登录徽标（`ConfigEditPanel` claude 分支显示已登录/未登录 tag）

### 4. 模型级端点过滤（渲染层）

- `useConfigMetadata` 的 `makeModelFilter` 增加模型能力校验：`ModelCatalogItem` 若携带端点/协议信息则按工具协议过滤；字段缺失时回退账户级过滤（渐进增强，不破坏现有行为）

## 不修改（YAGNI 裁剪）

- cherry 的 BinaryManager/mise 体系：yuan 用 npm 体系已等价
- own-login 虚拟条目/权限模式表单：已有等价实现
- cherry 的 5 分钟终端探测缓存：yuan 已有

## Impact

- 影响文件：约 12 文件（3 新增 9 修改），主进程 codeCli 模块 + 渲染层 CodeCli hooks/组件
- 风险：中低——懒安装引入异步等待（需 loading 反馈），对账为只读操作无风险；模型过滤为渐进增强
- 验证：单测（connectionAudit 解析/比对、claudeLogin 探测 mock、launch 懒安装分支）+ handler 测试回归 + 冒烟
