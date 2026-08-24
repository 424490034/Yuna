## Why

OpenClaw 运行时（`~/.openclaw/openclaw.json`）的默认模型 `agents.defaults.model.primary`
与实际账户 store（`yuanx-providers.json`）的默认账户出现不一致：

- UI（账户 store）默认账户为 996AI（`custom-b2c9b1a7`，协议 `openai-completions`）
- 运行时 primary 被写成了 996ai-claude（`custom-custom54`，协议 `anthropic-messages`）

该漂移导致 **main agent 以 anthropic 协议 + 无 `/v1` 的 baseUrl 运行**，请求路径/协议不匹配
导致普通对话（QQ 等）取到错误的模型配置，出现"已启动但渠道无反应"的现象；而 cron 走独立
会话 lane 不受影响。用户从未把 996ai-claude 设为默认账户，属于代码同步缺陷。

## What Changes

- 修复 `provider-runtime-sync` 中默认账户 → `agents.defaults.model.primary` 的写入逻辑，
  确保 primary 始终与 `defaultProviderAccountId` 指向的账户一致，不会漂移到其他非默认账户
- 当检测到 `agents.defaults.model.primary` 引用的 provider 不属于任何账户（孤儿 provider）时，
  触发纠正或清理，避免其成为 main 的运行时模型
- 覆盖：设置默认账户、创建/更新 custom provider、为编码 CLI（Claude Code）新增 anthropic 账户
  等路径均不得污染 primary
- 验证：单元测试覆盖「默认账户变更」「新增非默认 anthropic custom provider」两种场景，
  断言 primary 与默认账户保持一致

## Capabilities

### New Capabilities

无

### Modified Capabilities

`openclaw-provider-sync` / `openclaw-auth`

## Impact

- `src/main/utils/openclaw/services/providers/provider-runtime-sync.ts`：默认模型写入逻辑
- `src/main/utils/openclaw/utils/openclaw-auth.ts`：默认模型纠正/孤儿清理逻辑（必要时）
- `src/main/utils/openclaw/utils/provider-keys.ts`：孤儿 provider 判定（必要时）
- 相应单元测试文件