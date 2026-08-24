# fix-provider-default-model-sync — 设计

## 背景

- UI 默认账户来自 store `yuanx-providers.json` 的 `defaultProviderAccountId`
- OpenClaw 运行时默认模型来自 openclaw.json 的 `agents.defaults.model.primary`
- 二者本应一致，但存在漂移：primary 可被写成非默认账户（如 anthropic 的 `custom-*`），
  导致 main agent 用错协议运行，普通对话无响应

## 现有写入路径（primary 的来源）

`agents.defaults.model.primary` 只通过以下入口写入：

1. `syncDefaultProviderToRuntime(providerId)` — 设置默认账户时（nodeServer `provider-accounts/default.ts` PUT）
2. `syncUpdatedProviderToRuntime(config)` — 更新账户，且 `defaultProviderId === config.id` 时
3. `syncDeletedProviderToRuntime` 删除默认时选定 `replacementDefault` 后写回
4. OAuth 回填（browser/device oauth）写各自 OAuth provider

缺陷核心：这些路径依赖「写入时刻正确」，但缺乏**运行时的最终一致性校验**。一旦某路径把
非默认账户写入 primary（或 store 默认账户变更后未触发纠正），漂移就会持续存在。

## 方案：启动时一致性校验（确定性防御）

采用「启动时 + 默认账户变更时」的主动纠正，而非定位单一写入入口猜想：

### 1. 新增 `reconcileDefaultModelToStoreDefault()`

在启动同步链中（`syncAllProviderAuthToRuntime` 或单独的初始化钩子）调用：

1. 读取 `getDefaultProviderAccountId()`（store 默认账户 id）
2. 通过 `resolveRuntimeProviderKey` 计算该账户对应的运行时 key `ock` 与 `modelRef`
3. 读取 openclaw.json 的 `agents.defaults.model.primary`
4. 若 `primary` 的 provider 段 ≠ 默认账户的 `ock`：
   - 将 primary 纠正为 `defaultAccount 的 ock/model`
   - 若原 primary 指向的 provider 不属于任何 store 账户（孤儿），清理该 provider 的默认绑定
5. 写入并持久化

### 2. 挂载点

- 应用启动主流程中 `syncAllProviderAuthToRuntime()` 之后调用（保证幂等、可重复）
- `syncDefaultProviderToRuntime` 内已有兼容逻辑，本次补充「若 primary 与目标默认账户不一致则强制纠正」

### 3. 防御完整（不改外部） 

- 不删除用户自建 provider（保留给 Claude Code 用）
- 仅纠正 `agents.defaults.model.primary` 使其指向默认账户
- 对新写入的 primary 追加断言：写入后该 provider 必须是 store 中的账户

## 边界

- Claude Code 等依赖 `anthropic-messages` 的 provider 保留，不作为 primary
- 多账户、删除默认、OAuth 场景均回到「primary = store 默认账户」这一不变量
- 不涉及 UI 改动（纯后端修复）

## 涉及文件

- `src/main/utils/openclaw/services/providers/provider-runtime-sync.ts`：新增 reconcile
- `src/main/utils/openclaw/utils/openclaw-auth.ts`：纠正/孤儿清理辅助
- `src/main/utils/openclaw/utils/provider-keys.ts`：孤儿判定（复用 `isRuntimeGeneratedProviderKey`）
- 测试：`tests/unit/` 下对应单测