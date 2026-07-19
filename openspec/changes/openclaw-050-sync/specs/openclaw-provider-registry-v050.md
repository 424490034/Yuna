# Delta Spec: openclaw-provider-registry-v050 - Provider 注册表 v0.5.0

## 一、新增 Provider

### Requirement: Z.AI CN/Global with Coding Plan

Provider 注册表必须新增 Z.AI CN 和 Z.AI Global 两个 provider，支持 Coding Plan。

**验收场景**：

- **Given** Provider 注册表加载
- **When** 查询 provider 列表
- **Then** 包含 Z.AI CN 和 Z.AI Global，均支持 Coding Plan

- **Given** 用户选择 Z.AI provider
- **When** 配置 API Key 或 Coding Plan
- **Then** 可正常发起聊天请求

### Requirement: Z.AI 图标注册

Provider 图标资源必须包含 Z.AI 图标。

**验收场景**：

- **Given** Provider 设置页面
- **When** 渲染 Z.AI provider
- **Then** 显示 `zai.svg` 图标

- **Given** `assets/providers/index.ts` 配置
- **When** 查询 provider 图标映射
- **Then** 包含 Z.AI 映射

## 二、默认模型更新

### Requirement: OpenRouter 默认模型

OpenRouter 的默认模型必须更新为 `openai/gpt-5.6-sol`。

**验收场景**：

- **Given** 用户新建 OpenRouter provider 配置
- **When** 未指定模型
- **Then** 默认模型为 `openai/gpt-5.6-sol`

- **Given** 已有 OpenRouter 配置使用旧默认模型
- **When** 用户未手动修改模型
- **Then** 保持用户已配置的模型，不强制覆盖

### Requirement: Anthropic 默认模型

Anthropic 的默认模型必须更新为 `Claude Opus 4.8`。

**验收场景**：

- **Given** 用户新建 Anthropic provider 配置
- **When** 未指定模型
- **Then** 默认模型为 `Claude Opus 4.8`

- **Given** 已有 Anthropic 配置使用旧默认模型
- **When** 用户未手动修改模型
- **Then** 保持用户已配置的模型，不强制覆盖

## 三、Agent Model Fallbacks

### Requirement: 切换模型时保留 fallbacks

切换模型时必须保留 agent model fallbacks，不得清除。

**验收场景**：

- **Given** Agent 配置了 model fallbacks（`[model-a, model-b]`）
- **When** 用户切换主模型为 `model-c`
- **Then** fallbacks 保留为 `[model-a, model-b]`，不被清除

- **Given** Agent 配置了 fallbacks
- **When** provider reload
- **Then** fallbacks 正确保留，不丢失

## 四、过期 OAuth 模型清理

### Requirement: 从聊天选择器移除过期 OAuth 模型

聊天模型选择器必须移除过期的 OAuth 模型，避免用户选择失效模型。

**验收场景**：

- **Given** 聊天模型选择器
- **When** 加载可选模型列表
- **Then** 过期 OAuth 模型不在列表中

- **Given** 用户已配置过期 OAuth 模型
- **When** 查看聊天选择器
- **Then** 该模型不显示，用户需重新选择有效模型

## 五、自定义 Provider 安全保障

### Requirement: contextWindow 默认值

自定义 provider 必须有 `contextWindow` 默认值，避免无限制上下文。

**验收场景**：

- **Given** 用户新建自定义 provider
- **When** 未指定 `contextWindow`
- **Then** 使用默认 `contextWindow` 值（与 ClawX 0.5.0 一致）

### Requirement: compaction safeguard

自定义 provider 必须有 compaction safeguard，避免上下文溢出。

**验收场景**：

- **Given** 自定义 provider 配置
- **When** 上下文接近 `contextWindow` 上限
- **Then** 触发 compaction safeguard，自动压缩上下文

- **Given** 自定义 provider 无 compaction 配置
- **When** 加载 provider
- **Then** 应用默认 safeguard，确保不溢出

## 六、Provider 服务逻辑

### Requirement: provider-service fallbacks 保留

`provider-service.ts` 必须保留 agent model fallbacks 逻辑。

**验收场景**：

- **Given** `provider-service.ts` 处理模型切换
- **When** 切换主模型
- **Then** 调用 fallbacks 保留逻辑，确保 agent 配置的 fallbacks 不丢失

### Requirement: provider-runtime-sync 同步

`provider-runtime-sync.ts` 必须同步 ClawX 0.5.0 的变更（22 行）。

**验收场景**：

- **Given** provider runtime sync 运行
- **When** 同步 provider 配置到运行时
- **Then** 按 ClawX 0.5.0 逻辑执行，包含 22 行变更
