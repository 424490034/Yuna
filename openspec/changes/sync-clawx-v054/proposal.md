# sync-clawx-v054 — 同步 ClawX v0.5.3 → v0.5.4

## Why（问题背景）

yuan-platform 的 openclaw 模块（`src/main/utils/openclaw` + `src/renderer/src/features/openclaw`）刚完成 ClawX v0.5.3 同步（已归档：`openspec/changes/archive/2026-08-25-sync-clawx-v053`）。ClawX 已发布 v0.5.4（tag `v0.5.4`，commit 32a4fbf5），包含多项稳定性修复与 openclaw 运行时升级，需要继续跟进同步，避免版本漂移。

## What（目标与范围）

以 ClawX `v0.5.4` tag 为基准（不含 main 上 v0.5.4 之后的 5 个 fix，留待下一轮），同步以下源码变更（已排除 docs/tests/harness/playwright/CI 等非产品代码）：

### 核心变更主题（v0.5.3..v0.5.4，17 个源码文件）

1. **Gateway 心跳恢复策略修复**（#1231 #1237 #1238）
   - `gateway/manager.ts`、`gateway/startup-orchestrator.ts`：心跳重启阈值 10→4 次；liveness 恢复加固
2. **Channels 插件连通性修复**（#1232 #1239 #1242）
   - `services/channels-api.ts`、`utils/channel-config.ts`、`utils/plugin-install.ts`：修复 Windows plugin peer links、避免 plugin 保存时重复重启 Gateway、恢复支持的渠道连通性
3. **openclaw 运行时升级 7.1 → 7.1-2**（#1236）
   - `package.json`、`patches/openclaw@2026.7.1-2.patch`（新增 patch 文件）
   - 关闭内部 control-plane 与 goal 工具默认值（#1235）
4. **ACP 恢复窗口加固**（#1240）
   - `services/acp-chat-service.ts`、`utils/openclaw-upgrade-snapshot.ts`：gateway 重启后保留 ACP lineage，避免误报断连
5. **配置写入层与认证修复**
   - `gateway/config-delivery.ts`、`gateway/config-sync.ts`：CAS 写入层调整
   - `utils/openclaw-auth.ts`：Gateway token 直传 ACP child（#1230 残留）
6. **shared 层**
   - `shared/host-api/contract.ts`、`shared/types/channel.ts`：契约与渠道类型调整
7. **前端**
   - `src/components/channels/ChannelConfigModal.tsx`、`src/pages/Channels/index.tsx`：渠道配置与页面（不支持的渠道目录条目移除 #1232）
   - `src/pages/Chat/ChatInput.tsx`、`src/components/web-browser/WebBrowserHost.tsx`
   - i18n `channels.json`（zh/en/ja/ru）

## 非目标

- main 上 v0.5.4 之后的 5 个提交（#1246 #1250 #1252 #1253 #1254，含 context compaction 优化）— 留待下一轮同步
- ClawX 的 e2e/unit 测试文件（tests/）、harness 规范文档、CI workflow、README/docs — 非产品代码
- v053 验证阶段保留的待启用项（channel-status.ts / openclaw-sdk.ts / extensions/）— 本轮不变，除非 v0.5.4 diff 直接涉及

## 平台适配原则（同 v053）

- ClawX 的 `window.clawx` 桥 → yuan 的 nodeServer（postIpcHttp/useRequest/NodeIPCServerUrl）
- 组件优先 yuan `src/renderer/src/components`，其次 antd；样式 styled-components
- 颜色/字体/字重强制走 `styles/Color.ts` / `FontSize.ts` / `FontWeight.ts`
- 每文件 ≤250 行、中文注释、无 any、组件化拆分

## 验收标准

- 所有涉及文件与 ClawX v0.5.4 对应文件语义一致（适配 yuan 架构除外）
- `pnpm run typecheck` 0 错误；`pnpm run lint`（涉及文件）0 错误；`npm run build` 成功
- 死代码/孤儿检查：v053 verify-checklist 第七节记录的保留项状态不变（或本变更有明确接入）
