# Sync ClawX v0.5.2 — Design

## 同步策略

采用 **ClawX 为准全量覆盖** 策略。对于每个 ClawX v0.5.2 中变更的文件，找到其在 yuan-platform 中的对应位置，直接以 ClawX 的最终版本覆盖，仅调整路径导入和引用。

### 文件映射规则

**后端（electron/ → src/main/utils/openclaw/）：**

| ClawX 路径 | yuan-platform 路径 | 操作 |
|------------|-------------------|------|
| electron/utils/openclaw-upgrade-snapshot.ts | src/main/utils/openclaw/utils/openclaw-upgrade-snapshot.ts | 新增 |
| electron/utils/safe-fs.ts | src/main/utils/openclaw/utils/safe-fs.ts | 新增 |
| electron/utils/openclaw-auth.ts | src/main/utils/openclaw/utils/openclaw-auth.ts | 覆盖 |
| electron/utils/openclaw-memory-search.ts | src/main/utils/openclaw/utils/openclaw-memory-search.ts | 覆盖 |
| electron/utils/plugin-install-index.ts | src/main/utils/openclaw/utils/plugin-install-index.ts | 覆盖 |
| electron/utils/plugin-install.ts | src/main/utils/openclaw/utils/plugin-install.ts | 覆盖 |
| electron/utils/store.ts | src/main/utils/openclaw/utils/store.ts | 覆盖 |
| electron/utils/browser-oauth.ts | src/main/utils/openclaw/utils/browser-oauth.ts | 覆盖 |
| electron/gateway/config-sync.ts | src/main/utils/openclaw/gateway/config-sync.ts | 覆盖 |
| electron/gateway/manager.ts | src/main/utils/openclaw/gateway/manager.ts | 覆盖 |
| electron/gateway/process-policy.ts | src/main/utils/openclaw/gateway/process-policy.ts | 覆盖 |
| electron/gateway/startup-recovery.ts | src/main/utils/openclaw/gateway/startup-recovery.ts | 覆盖 |
| electron/services/acp-chat-service.ts | src/main/utils/openclaw/services/acp/acp-chat-service.ts | 覆盖 |
| electron/services/cron-api.ts | src/main/utils/openclaw/services/cron-api.ts | 覆盖 |
| electron/services/web-browser-api.ts | src/main/utils/openclaw/services/web-browser-api.ts | 覆盖 |
| electron/services/providers/provider-runtime-sync.ts | src/main/utils/openclaw/services/providers/provider-runtime-sync.ts | 覆盖 |
| electron/shared/providers/registry.ts | src/main/utils/openclaw/shared/providers/registry.ts | 覆盖 |
| electron/main/web-browser-policy.ts | src/main/utils/openclaw/main/web-browser-policy.ts | 覆盖 |
| electron/main/web-browser-session.ts | src/main/utils/openclaw/main/web-browser-session.ts | 覆盖 |

**共享层（shared/ → src/main/utils/openclaw/shared/）：**

| ClawX 路径 | yuan-platform 路径 | 操作 |
|------------|-------------------|------|
| shared/chat/session-title.ts | src/main/utils/openclaw/shared/chat/session-title.ts | 覆盖 |
| shared/host-api/contract.ts | src/main/utils/openclaw/shared/host-api/contract.ts | 覆盖 |
| shared/sidebar-layout.ts | src/main/utils/openclaw/shared/sidebar-layout.ts | 覆盖 |
| shared/web-browser.ts | src/main/utils/openclaw/shared/web-browser.ts | 覆盖 |

**构建脚本（scripts/ → 待确认）：**

| ClawX 路径 | yuan-platform 路径 | 操作 |
|------------|-------------------|------|
| scripts/bundle-openclaw.mjs | 需要确认是否存在对应文件 | 覆盖或跳过 |

**前端（src/ → src/renderer/src/features/openclaw/）：**

| ClawX 路径 | yuan-platform 路径 | 操作 |
|------------|-------------------|------|
| src/components/common/BrowserLink.tsx | 新增，路径待确认 | 新增 |
| src/components/file-preview/ArtifactPanel.tsx | components/file-preview/ArtifactPanel.tsx | 覆盖 |
| src/components/file-preview/FilePreviewBody.tsx | components/file-preview/FilePreviewBody.tsx | 覆盖 |
| src/components/file-preview/HtmlPreview.tsx | components/file-preview/HtmlPreview.tsx | 删除 |
| src/components/file-preview/MarkdownPreview.tsx | components/file-preview/MarkdownPreview.tsx | 覆盖 |
| src/components/layout/Sidebar.tsx | components/layout/Sidebar.tsx | 覆盖 |
| src/components/layout/session-buckets.ts | components/layout/session-buckets.ts | 覆盖 |
| src/components/web-browser/WebBrowserAnchor.tsx | 需要确认路径 | 覆盖 |
| src/components/web-browser/WebBrowserHost.tsx | 需要确认路径 | 覆盖 |
| src/components/web-browser/WebBrowserToolbar.tsx | 需要确认路径 | 删除 |
| src/lib/cron-session-history.ts | lib/cron-session-history.ts | 新增 |
| src/lib/host-api.ts | lib/host-api.ts | 覆盖 |
| src/lib/local-html-browser.ts | lib/local-html-browser.ts | 新增 |
| src/lib/providers.ts | lib/providers.ts | 覆盖 |
| src/lib/workspace-context.ts | lib/workspace-context.ts | 覆盖 |
| src/pages/Chat/AcpAssistantTurn.tsx | pages/Chat/AcpAssistantTurn.tsx | 覆盖 |
| src/pages/Chat/AcpAttachmentPart.tsx | pages/Chat/AcpAttachmentPart.tsx | 覆盖 |
| src/pages/Chat/AcpFileCard.tsx | components/AcpFileCard.tsx | 覆盖 |
| src/pages/Chat/AcpMessageSegment.tsx | pages/Chat/AcpMessageSegment.tsx | 覆盖 |
| src/pages/Chat/AcpToolCallCard.tsx | pages/Chat/AcpToolCallCard.tsx | 覆盖 |
| src/pages/Chat/AcpToolCallsGroup.tsx | pages/Chat/AcpToolCallsGroup.tsx | 新增 |
| src/pages/Chat/AcpTurnFileActivity.tsx | pages/Chat/AcpTurnFileActivity.tsx | 覆盖 |
| src/pages/Chat/ChatMessage.tsx | pages/Chat/ChatMessage.tsx | 覆盖 |
| src/pages/Chat/ExecutionGraphCard.tsx | pages/Chat/ExecutionGraphCard.tsx | 覆盖 |
| src/pages/Chat/index.tsx | pages/Chat/index.tsx | 覆盖 |
| src/stores/acp-chat-session.ts | stores/acp-chat-session.ts | 覆盖 |
| src/stores/artifact-panel.ts | stores/artifact-panel.ts | 覆盖 |
| src/stores/settings.ts | stores/settings.ts | 覆盖 |

## 注意事项

1. **路径导入调整**：ClawX 使用相对路径（如 `'./logger'`、`'../../shared/host-api/contract'`），yuan-platform 需要调整为对应路径
2. **Electron API 差异**：yuan-platform 使用 nodeServer 通信方式，ClawX 的 electron 特有 API（如 `app.getPath()`）需要适配
3. **WebBrowser 组件**：ClawX v0.5.2 大幅简化了 WebBrowser 相关组件，yuan-platform 需要确认是否有对应的 WebBrowser 组件及适配方式
4. **i18n 排除**：所有 shared/i18n/ 和 locales/ 下的文件不参与同步
5. **测试文件不参与同步**：tests/ 目录下的文件不参与同步，但需确保功能正确性