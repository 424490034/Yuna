# Tasks — sync-clawx-v054

## Wave 1：共享层 + 运行时升级
- [x] 1.1 同步 shared/host-api/contract.ts（+2 行语义合并）
- [x] 1.2 同步 shared/types/channel.ts（-252 行：移除不支持渠道目录条目 #1232）
- [x] 1.3 拷贝 patches/openclaw@2026.7.1-2.patch，package.json openclaw 7.1→7.1-2
- [x] 1.4 关闭内部 control-plane 与 goal 工具默认值（#1235）

## Wave 2：gateway
- [x] 2.1 同步 gateway/manager.ts（心跳重启阈值 10→4、liveness 恢复加固 #1231 #1237 #1238）
- [x] 2.2 同步 gateway/startup-orchestrator.ts（恢复策略联动）
- [x] 2.3 同步 gateway/config-delivery.ts（CAS 写入层调整）
- [x] 2.4 同步 gateway/config-sync.ts（CAS 联动）
- [x] 2.5 联动核查 utils/gateway-health.ts 阈值一致性

## Wave 3：utils
- [x] 3.1 同步 utils/channel-config.ts（plugin mirror 重构，192 行）
- [x] 3.2 同步 utils/plugin-install.ts（Windows peer links、避免重复重启 #1232）
- [x] 3.3 同步 utils/openclaw-auth.ts（Gateway token 直传 ACP child，200 行 #1230）
- [x] 3.4 同步 utils/openclaw-upgrade-snapshot.ts（ACP 恢复窗口，+85 行 #1240）

## Wave 4：services
- [x] 4.1 同步 services/acp/acp-chat-service.ts（保留 ACP lineage #1240；spawnConnection async + OPENCLAW_GATEWAY_TOKEN 已确认就位）
- [x] 4.2 channels-api 语义移植到 nodeServer channels 路由（config.ts：CHANNEL_PLUGIN_INSTALLERS 表 + Promise.all 并行 + peerLinkOk 审计 + activationPending + 避免与 code-1012 重载竞争的重启策略 #1239 #1242）

## Wave 5：前端
- [x] 5.1 同步 components/channels/ChannelConfigModal.tsx（核查：yuan 无 fetchChannels 调用与 800ms 延迟，无需变更）
- [x] 5.2 同步 pages/Channels/index.tsx（isSupportedChannelType 过滤/configuredGroups 简化/乐观删除均已就位；fetchPageData 本身即文件视图读取，configOnly 语义为默认行为）
- [x] 5.3 同步 pages/Chat/ChatInput.tsx（占位文案仅在 gatewayUnavailable 时显示）
- [x] 5.4 WebBrowserHost.tsx：yuan 架构不同（无 did-attach/navigateToPreview 模式，导航走 hostApi.webBrowser.navigate），dom-ready 修复不适用，记录跳过
- [x] 5.5 渠道 i18n/选项文案：yuan 无已移除渠道（signal/imessage/matrix 等）的引用，无需清理

## Wave 6：构建与验证
- [x] 6.1 pnpm run typecheck 0 错误（Wave 3/4/5 各复验一次，全部通过）
- [x] 6.2 pnpm exec eslint（config.ts / ChatInput.tsx）0 错误
- [x] 6.3 pnpm run build 成功（renderer + main + preload 全部构建通过）
- [x] 6.4 v053 保留项核查：channel-status.ts / openclaw-sdk.ts / extensions/（4 文件）均保留未动；上游 v0.5.4 channels-api 仍引用 channel-status/openclaw-sdk，保留状态正确
