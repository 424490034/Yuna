# fix-provider-default-model-sync — 任务

## 任务列表

- [x] T1. 实现 `reconcileDefaultModelToStoreDefault()`
  - 读取 store 默认账户 → 计算运行时 key/modelRef → 对比 openclaw.json primary
  - 不一致时纠正 primary 并清理孤儿 provider 默认绑定
- [x] T2. 挂载 reconcile 到启动同步链（`syncAllProviderAuthToRuntime` 之后）与 `syncDefaultProviderToRuntime` 补充强制纠正
- [x] T3. 单元测试
  - 默认账户为 openai 而 primary 为 anthropic 时 → 纠正为 openai 默认账户
  - 新增非默认 anthropic custom provider 不污染 primary
  - 孤儿 provider（不属于任何账户）被清理默认绑定
  - 一致性时不做改动（幂等）

### 实现说明

- `reconcileDefaultModelToStoreDefault()` 挂载于 `syncAllProviderAuthToRuntime()` 启动同步链末端，随每次启动自动自愈，发布到所有用户，无需手工改 openclaw.json。
- 决策逻辑提炼为纯函数 `decidePrimaryReconcileDefault()`，与 I/O 解耦，便于单测。
- 新增 `isProviderOwnedByAnyAccount()` 识别孤儿 provider，清理其残留默认绑定。

## 技术债影响

- 无已知技术债

## 验收标准

- 启动后 openclaw.json 的 `agents.defaults.model.primary` 与 store 默认账户一致
- 新增 anthropic provider（给 Claude Code）后 main 的 primary 不被污染
- 相关单元测试全部通过