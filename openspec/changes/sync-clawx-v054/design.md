---
pulse_change: sync-clawx-v054
role: technical-design
canonical_spec: openspec
---

# Sync ClawX v0.5.4 — Design

## 同步策略

沿用 v053 验证过的 **语义移植 + 保留本地定制** 策略（v054 变更量远小于 v053，无前端架构重构）：

- **后端/共享层**：以 v0.5.4 最终版本为基准，对 diff 涉及文件做语义级移植；yuan 已有的中文注释、nodeServer 适配、本地定制结构保留，仅合并 v0.5.4 语义改动。
- **前端**：仅 4 个文件小改动（ChannelConfigModal / Channels 页面 / ChatInput / WebBrowserHost），跟随上游语义，适配 yuan 组件规范（antd/styled-components）。
- **补丁文件**：`patches/openclaw@2026.7.1-2.patch` 直接拷贝至 yuan `patches/`，`package.json` 中 openclaw 依赖版本号同步更新。

## 文件映射（17 个源码文件）

### 后端（electron/ → src/main/utils/openclaw/）

| ClawX v0.5.4 路径 | yuan 路径 | 操作 | 主题 |
|---|---|---|---|
| electron/gateway/manager.ts | gateway/manager.ts | 语义合并 | 心跳重启阈值 10→4、liveness 恢复加固（#1231 #1237 #1238） |
| electron/gateway/startup-orchestrator.ts | gateway/startup-orchestrator.ts | 语义合并 | 心跳恢复策略联动 |
| electron/gateway/config-delivery.ts | gateway/config-delivery.ts | 语义合并 | CAS 写入层调整（22 行新增） |
| electron/gateway/config-sync.ts | gateway/config-sync.ts | 语义合并 | CAS 写入层联动（18 行） |
| electron/services/acp-chat-service.ts | services/acp/acp-chat-service.ts | 语义合并 | gateway 重启后保留 ACP lineage（#1240） |
| electron/services/channels-api.ts | nodeServer channels 路由（server/openclaw/channels/*） | 语义移植 | 渠道连通性修复、延迟优化（#1239 #1242） |
| electron/utils/channel-config.ts | utils/channel-config.ts | 语义合并 | plugin mirror 重构（192 行，最大单文件） |
| electron/utils/plugin-install.ts | utils/plugin-install.ts | 语义合并 | Windows peer links 修复、避免重复重启 Gateway（#1232） |
| electron/utils/openclaw-auth.ts | utils/openclaw-auth.ts | 语义合并 | Gateway token 直传 ACP child（200 行，#1230 残留） |
| electron/utils/openclaw-upgrade-snapshot.ts | utils/openclaw-upgrade-snapshot.ts | 语义合并 | ACP 恢复窗口（85 行新增） |

### 共享层（shared/ → src/main/utils/openclaw/shared/）

| ClawX 路径 | yuan 路径 | 操作 |
|---|---|---|
| shared/host-api/contract.ts | shared/host-api/contract.ts | 语义合并（+2 行） |
| shared/types/channel.ts | shared/types/channel.ts（若无则对应类型位置） | 语义合并（-252 行：移除不支持渠道目录条目 #1232） |

### 运行时与补丁

| ClawX 路径 | yuan 路径 | 操作 |
|---|---|---|
| package.json（openclaw 版本 + goal/control-plane 默认值） | package.json | 版本号 7.1→7.1-2、默认值关闭（#1235 #1236） |
| patches/openclaw@2026.7.1-2.patch | patches/openclaw@2026.7.1-2.patch | 新增（695 行，含 restart-recovery patch） |

### 前端（src/ → src/renderer/src/features/openclaw/）

| ClawX 路径 | yuan 路径 | 操作 |
|---|---|---|
| src/components/channels/ChannelConfigModal.tsx | components/channels/ChannelConfigModal.tsx | 语义合并（6 行） |
| src/pages/Channels/index.tsx | pages/Channels/index.tsx | 语义合并（51 行：不支持渠道目录条目移除、保存/删除延迟优化） |
| src/pages/Chat/ChatInput.tsx | pages/Chat/ChatInput.tsx | 语义合并（3 行） |
| src/components/web-browser/WebBrowserHost.tsx | 评估：yuan openclaw feature 无 web-browser 目录 | build 阶段确认是否存在，不存在则评估是否需要移植或记录跳过 |
| shared/i18n/locales/*/channels.json（-127×4） | yuan 渠道文案对应位置 | 随 channel.ts 目录条目移除同步清理 yuan 相关文案/选项 |

## 关键决策点

1. **心跳阈值回退**：v053 曾把 HEARTBEAT 4→10，v0.5.4 又改回 4 次恢复策略（`gateway-heartbeat-recovery-after-four-misses`）——同步时确认 gateway-health.ts / manager.ts 两处联动一致。
2. **channel.ts 大幅删减（-252 行）**：上游移除了大量不支持的渠道类型定义，yuan 侧需同步收缩 channel-config/plugin-install/前端渠道选项，避免残留死类型。
3. **WebBrowserHost**：diff 仅 +8 行；yuan 若无该组件则不引入，记录在案。

## 非目标（同 proposal）

main 上 v0.5.4 之后 5 提交、tests/harness/CI/docs、v053 保留待启用项（channel-status.ts / openclaw-sdk.ts / extensions/）——本轮不动。
