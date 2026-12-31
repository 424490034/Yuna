# 模型提供商启用/禁用开关 设计文档

> 日期：2026-12-31 · 状态：已确认（用户批准：复用停用链路 + 选择器全面隐藏 + 顺带修复图标破图）

## 一、需求

IDE 设置 → 模型 → 提供商列表折叠头，在「复制提供商」按钮旁新增启用/禁用 Switch；提供商停用后从所有模型选择器中隐藏。

## 二、语义（复用现有停用链路）

- 开关 = `providerPolicies[policyKey].disabledReason` 的快捷读写；`policyKey = 平台 ? ocp- 剥前缀后的账户 id : provider.id`（复用 `ModelsProviderCard` 现有口径）。
- 关闭：已有自定义 `disabledReason` 保留原文案，否则写默认文案「已在设置中停用」；`loginWarning` 不动。
- 开启：清除 `disabledReason`（策略条目仅剩 `loginWarning` 时保留条目，否则删键）。
- 写回走 `useSettings.onChangeProviderPolicies`（null 墓碑落盘），受控 Switch 同步更新，无重复触发面。
- 运行时拦截继承现状：主进程 `providerPolicyCore.assertProviderEnabled` 全链路硬拦截（模型创建/会话请求/登录门/token 刷新），新旧会话下一条消息均被拦截并提示原因。

## 三、UI（ModelsProviderSummary）

- antd `Switch size="small"`，位于复制按钮左侧同一行；`title`/`aria-label` 动态（启用中→「停用提供商」，停用中→「启用提供商」）。
- 停用态：提供商名称 muted + 「已停用」pill；样式追加 `agent-chat/src/styles/index.css`，仅用 `--void-*` 令牌。
- `providerPolicies` / `onChangeProviderPolicies` 由 `ModelsProviderCard` 透传进 Summary。

## 四、选择器全面隐藏（共享过滤 + 四接入点）

新增 `agent-chat/src/utils/providerDisabledFilter.ts`：

- `providerPolicyKeyOf(provider)`：平台剥 `ocp-` 前缀，本地取 id。
- `collectDisabledProviderKeys(providers, policies): Set<string>`。

接入点：

| # | 文件 | 改法 |
|---|---|---|
| 1 | `utils/modelSelectorIndex.ts` `buildModelPickerItems` | 增加可选 `options.disabledProviderKeys` 参数，命中即跳过该条目（覆盖 composer 选择器、Plan、EditorPane、右栏、slash `/switch`、AppShellOverlays 等全部下游） |
| 2 | `hooks/useSettings.ts` | modelPickerItems memo 由 `providerPolicies` state 派生 disabled keys 传入；索引 `entryById` 保持全量（胶囊回显不受影响） |
| 3 | `runtime/modelBridgeCatalog.ts` `buildModelPickerItems(snapshot)` | 内部读 `snapshot.providerPolicies` 过滤；`selectedModelLabel` 回显兜底改走全量 entries（避免停用模型裸显 id） |
| 4 | `components/settings/models/ModelsGlobalDefaultSelect.tsx`、`components/settings/SettingsRoleModelsPanel.tsx` | 传入 policies 过滤 options；当前值命中停用提供商时保留置灰回显项并加「已停用」后缀（防裸 id + 防呆） |

不改动：`enabledIds` 持久化语义、`resolveDefaultModel` 校验口径、模型前沿只读面板、主进程。

## 五、图标破图修复（顺带）

`agent-chat/src/assets/providers/` 目录缺失导致 `import.meta.glob` 为空、`getProviderIconUrl()` 恒返回空串，平台提供商折叠头渲染 `<img src="">` 破图空框。按闭包自包含原则，将 yuna feature 的 18 个厂商 SVG 拷入该目录。

## 六、i18n

`settings.providerToggle.enable` / `settings.providerToggle.disable` / `settings.providerToggle.disabledBadge` / `settings.providerToggle.disabledByToggle`（zh-CN + en）。

## 七、测试与验收

- jest（核心 utils 强制）：`providerDisabledFilter`、`modelSelectorIndex` 过滤、`modelBridgeCatalog` 快照过滤、`ModelsGlobalDefaultSelect` 回显置灰。
- 质检串行：`lint:changed` → `typecheck:changed` → 相关 jest。
- 实机验收（`pnpm run start:debug:ide`）：开关切换、四个接入点过滤、停用后请求报错文案、恢复启用、明暗主题。
