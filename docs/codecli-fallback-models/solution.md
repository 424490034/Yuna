---
pulse_change: codecli-fallback-models
workflow: full
role: technical-design
canonical_spec: openspec
status: approved
---

# 技术方案 — 编码 CLI 备选模型传递（codecli-fallback-models）

> design 阶段 Design Doc（技术设计文档）。需求与规格以 OpenSpec 为唯一规范源：change 基线见 `openspec/changes/codecli-fallback-models/`（proposal/design/tasks/delta specs）；需求决议见 `.pulse/handoff/brainstorm-summary.md`。

## 1. 目标与范围

- 终端路径（CLI 页）：网关覆盖保留 fallbackModels；Kimi 配置展开备用模型
- ACP 路径（核心）：会话启动由「CLI 面板提供商 + 面板模型」改为「对话框所选模型驱动」——复用所选模型对应提供商凭证、默认选中该模型、该提供商其余模型经写盘展开天然进入会话模型选择器
- 非目标：终端 env 型 CLI 的多模型列表注入（无通道）；平台向 AcpSessionInit.models 注入条目；启动前模型可用性预校验

## 2. 三项关键决议（用户确认）

| # | 决议 | 内容 |
|---|------|------|
| Q1 | 写盘驱动 | 写盘型 CLI 凭证只能来自 config 文件（`buildLaunchEnv` 仅覆盖 claude/codex/antigravity/qwen 四类，代码已证实）。ACP 启动时按对话框所选提供商执行一次结构化写盘，CLI 自己上报主模型+全部备选；**不做平台注入** |
| Q2 | 前端拦截 | 对话框无「当前生效模型 id」（会话覆盖空且无全局默认）时，点击 ACP CLI 直接提示先选择模型，不发起启动请求；不回退面板链路 |
| Q3 | 判定消解 | 多模型能力不再需要判定字段：写盘展开后 CLI 上报即事实（models 非空=可选）；CLI 无模型选择器时仅主模型 env/config 生效（现状） |

## 3. ACP 启动链路（核心改造）

### 3.1 数据流

```
对话框模型选择器（id = "providerId/apiModelId"，providerId 为 OpenClaw 供应商账户 id）
  ├─ 无生效模型 → 前端拦截提示，不发起请求（Q2）
  └─ 有生效模型 → CodeCliAcpStartSession 请求携带 model id
      └─ acpStartSessionHandler：
          1. strip 前缀解析 providerId + apiModelId
          2. resolveProviderConfig(providerId) → 凭证 + fallbackModels（现有函数，已解析备用模型）
          3. 分派：
             ├─ env 型（!isFileConfiguredCli）：buildLaunchEnv(preset, resolved, apiModelId)
             │    （不写盘；buildLaunchEnv 现有 switch 即为 env 型清单）
             └─ 写盘型（isFileConfiguredCli）：
                a. 读 BinaryPreferenceStore.toolStates[cliId].providers[providerId]?.config
                   （per-provider configBlob 已持久化，CliProviderConfig.config；无记录用空对象）
                b. 复用结构化写盘链路（writeConfigFilesHandler 的核心路径抽为可复用函数）：
                   toolId + providerId + config + model=apiModelId + modelMeta（模型目录元数据）
                   + gateway（与 spawn 同源 resolveGatewayRuntime()）
                   → builder 展开 fallbackModels → CLI config 落盘
                c. enable 语义：更新 toolStates[cliId].current = providerId（面板联动，已接受）
          4. spawn（getSpawnSpecInternal 凭证 env 用步骤 2/3 的 resolved，替代 resolveToolProvider 面板来源）
          5. 默认选中：写盘/env 注入已将所选模型设为 CLI 主模型，会话默认即所选模型，通常无需额外 setConfig；
             兜底仅当 ensureSession 返回的 currentModelId 与所选模型不符时，从 sessionInit.models 中
             匹配 apiModelId 对应条目的 CLI 内部 id 后 setConfig（匹配不到则跳过——CLI 已用主模型），
             禁止将对话框目录 id 裸名直接下发 setConfigOption（CLI 仅识别自身 config id）
```

### 3.2 改造点清单

| 文件 | 改造 |
|------|------|
| `src/main/utils/nodeServer/server/ai/codeCliAcp.ts` | acpStartSessionHandler：model id 解析 → 提供商解析 → 写盘/env 分派 → 传递凭证来源给 getSpawnSpecInternal；getSpawnSpecInternal 增加可选「已解析凭证」入参（避免重复解析，替代 resolveToolProvider 面板来源） |
| `src/main/utils/nodeServer/server/ai/codeCli/writeConfig.ts` | 结构化写盘核心路径抽为可复用函数（writeForProvider(toolId, providerId, config, model, gateway, modelMeta)），HTTP handler 与 ACP 驱动共用 |
| `src/renderer/.../AppMainWorkspace.tsx` | ACP 启动调用点（L3610）携带当前生效模型 id；无生效模型时拦截提示；AgentChatAcpStatusCard 重试路径同步 |
| `src/shared/types/codeCliAcp.ts` | CodeCliAcpStartSession 入参类型补 model?: string |

### 3.3 模型 id 格式约定

- 对话框目录 id：`providerId/apiModelId`（stripModelProviderPrefix 处理）
- 写盘后 CLI 内部 id：由各 CLI builder 保证方言正确（OpenCode = `providerKey/model`；网关模式主模型 = `providerId:apiModelId` 地址格式，经 formatGatewayModelId）
- 会话内切换：setConfigOption 下发 CLI 上报的自身 config id（现状不变）

## 4. 终端路径改造

1. **applyGatewayOverride 保留 fallbackModels**（runtime.ts L199）：返回对象补充 `fallbackModels: resolved.fallbackModels`；网关模式下 OpenCode/Pi builder 重新拿到备用模型展开
2. **Kimi builder 展开**（configBuilders/kimi.ts）：config.toml models 表展开 fallbackModels（主模型保留现有写法，备用模型按主模型能力兜底，对齐 OpenCode builder L170-187 模式）

不变项：OpenCode/Pi 非网关路径已有展开；env 型 CLI 终端路径单模型注入。

## 5. 错误处理与边界

| 场景 | 行为 |
|------|------|
| 对话框所选模型提供商已删除/无凭证 | resolveProviderConfig 返回 null → 沿用 ACP 错误链路（provider 解析失败提示），不静默回退面板提供商 |
| 该 CLI 从未启用过该提供商（store 无 configBlob） | config 用空对象，builder 按默认参数写盘 |
| 写盘失败（磁盘/校验） | 启动中止，错误经 AcpServiceError 链路提示 |
| CLI 无 ACP 模型选择器 | 仅主模型 env/config 生效；无备选可切（现状行为） |
| 模型切换失败 | 容错：现有 ACP 错误链路提示（model_not_found 分类已有一期自愈逻辑） |
| dormant 唤醒/恢复会话 | resumeKind 分支照旧；绑定 model 以会话持久化值为准 |

## 6. 测试策略

- 单测（jest，主进程 TDD）：
  - applyGatewayOverride 保留 fallbackModels
  - Kimi builder 展开 fallbackModels（含主模型能力兜底断言）
  - ACP handler：model id 解析（带/不带前缀）、写盘型/env 型分派、configBlob 缺省、store current 联动
  - writeForProvider 复用函数：providerId 路径凭证解析 + gateway 同源
- 回归：终端启动（网关/非网关 × OpenCode/Pi/Kimi/claude）、CLI 面板启用流程、ACP 启动/唤醒/模型切换/权限路由
- 手动验收：对话框选 A 提供商模型启动 OpenCode ACP → 面板 current 变 A → 会话选择器含 A 全部模型且默认选中所选 → 切换 B 模型生效
