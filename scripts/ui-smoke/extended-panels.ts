// 明暗主题冒烟扩展面：本地模型、MCP/审批脱敏、设置事件刷新、错误气泡折叠、渲染流式尾部
import type { PanelSpec } from './panel-checks';

// 本轮新增面清单；与基础 PANEL_SPECS 合并执行，保持基础清单契约不变
export const EXTENDED_PANEL_SPECS: readonly PanelSpec[] = [
  {
    id: 'localModels',
    kind: 'settings',
    nav: 'localModels',
    selectors: [
      '.ref-local-model-panel',
      '.ref-local-model-list',
      '.ref-local-model-card',
      '.ref-local-model-card-title',
      '.ref-local-model-actions',
      '.ref-mcp-status',
    ],
    // 卡片标题需唯一，避免同一模型重复渲染
    duplicateTextSelectors: ['.ref-local-model-card-title'],
    // 覆盖：本地模型面板（下载/就绪态徽标与操作按钮）
    checks: ['localModels'],
  },
  {
    id: 'mcpSanitized',
    kind: 'settings',
    nav: 'ecosystem',
    reveal: 'ecosystemMcpTab',
    selectors: [
      '.ref-settings-panel--mcp',
      '.ref-settings-mcp-toolbar',
      '.ref-settings-mcp-servers',
      '.ref-settings-mcp-servers-title',
    ],
    // 覆盖：MCP 脱敏展示 + 设置事件刷新
    sensitiveScan: true,
    refresh: 'settingsEvent',
    checks: ['mcpSanitized', 'settingsEventRefresh'],
  },
  {
    id: 'approvalSanitized',
    kind: 'settings',
    nav: 'models',
    tab: 'plan',
    selectors: ['[data-testid="settings-approval-records-card"]'],
    // 覆盖：审批记录脱敏展示
    sensitiveScan: true,
    checks: ['approvalSanitized'],
  },
  {
    id: 'errorBubbleCollapse',
    kind: 'chat',
    selectors: ['.ref-md-root--chat-error', '.ref-error-body'],
    // 对话流内面：无历史错误消息时跳过长轮询
    optional: true,
    timeoutMs: 4000,
    interaction: 'errorExpand',
    // 覆盖：错误气泡折叠/展开
    checks: ['errorBubbleCollapse'],
  },
  {
    id: 'streamingTail',
    kind: 'chat',
    selectors: ['.ref-msg-slot--assistant'],
    // 流式尾部需实机进行中回合；无消息时跳过
    optional: true,
    timeoutMs: 4000,
    // 覆盖：渲染流式尾部承载区
    checks: ['streamingTail'],
  },
  {
    id: 'externalCallsRelay',
    kind: 'settings',
    nav: 'externalCalls',
    selectors: [
      '.ref-settings-relay-card',
      '.ref-settings-relay-actions',
      '.ref-settings-capability-block',
    ],
    // 中继偏好/引导卡仅在 externalBrowserMode=auto 时渲染；非 auto 环境跳过
    optional: true,
    timeoutMs: 4000,
    // 覆盖：浏览器中继目标偏好 + 引导卡（明暗双主题布局与文案）
  },
];
