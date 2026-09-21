// info 执行模式工具定义
// info 允许用户在 Agent 会话中切换 Claude SDK 执行模式(5 档:默认/接受编辑/计划模式/绕过权限/自动)
// info 参考 mcpStatusTool 弹框交互:注册 launcher,点击后打开 quick panel 列表展示执行模式选项

import React, { useCallback, useEffect, useMemo } from 'react';
import { Shield } from 'lucide-react';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import type { ComposerToolLauncher } from '../../toolLauncher';
import type { QuickPanelListItem } from '../../quickPanel/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';
import { useAgent } from '../../adapter/useAgent';
import { useUpdateAgent } from '../../adapter/useUpdateAgent';

// info 执行模式启动器 ID(与自定义工具栏工具 id 同一命名空间)
export const EXECUTION_MODE_LAUNCHER_ID = 'execution-mode';

// info 执行模式选项(对应主进程 normalizeClaudePermissionMode 5 档白名单)
export interface ExecutionModeCard {
  // info 模式标识
  mode: string;
  // info 显示标签
  label: string;
  // info 描述文本
  description: string;
  // info 是否为危险操作(绕过权限等)
  dangerous?: boolean;
}

// info 5 档执行模式卡片(含 auto,方案 3 补齐)
export const EXECUTION_MODE_CARDS: ExecutionModeCard[] = [
  {
    mode: 'default',
    label: '默认',
    description: '每个操作都需要确认权限',
  },
  {
    mode: 'acceptEdits',
    label: '接受编辑',
    description: '自动接受文件编辑',
  },
  {
    mode: 'plan',
    label: '计划模式',
    description: '先计划，后执行',
  },
  {
    mode: 'bypassPermissions',
    label: '绕过权限',
    description: '允许所有操作无需确认',
    dangerous: true,
  },
  {
    mode: 'auto',
    label: '自动',
    description: '自动选择执行模式',
  },
];

// info 执行模式运行时上下文类型
type ExecutionModeToolContext = ToolRenderContext<
  readonly [],
  readonly []
>;

// info 执行模式运行时组件
// info 注册 launcher:点击后 quick panel 打开执行模式列表,选择后持久化到 aiRuntime Agent 配置
// info 双体系适配:featureType 内置 Agent 走 featureAgent 链路,自定义/预置子智能体走 subagent 链路
const ExecutionModeToolRuntime = ({ context }: { context: ExecutionModeToolContext }) => {
  const { launcher, session: _session } = context;

  // info 优先使用 featureType（components/ai/shared 独立体系的内置 Agent），
  // info 回退到 session.agentId（AgentComposer 的自定义/预置子智能体）
  const featureType = _session?.featureType ?? null;
  const agentId = featureType ?? _session?.agentId ?? null;

  const { agent, isLoading: isAgentLoading } = useAgent(agentId);
  const { updateAgent, isLoading: isUpdateLoading } = useUpdateAgent();

  // info 当前执行模式(默认 default)
  const currentMode = agent?.configuration?.permission_mode ?? 'default';

  // info 选择执行模式并持久化（按体系分发由 useUpdateAgent 内部处理）
  const handleSelectMode = useCallback(
    async (nextMode: string) => {
      if (!agentId) return;
      await updateAgent({ agentId, permission_mode: nextMode });
    },
    [agentId, updateAgent],
  );

  // info 构建执行模式列表项
  // info auto 档仅 featureType 体系支持（subagent PermissionMode 类型仅 4 档），非 featureType 时隐藏
  const modeItems = useMemo<QuickPanelListItem[]>(
    () => {
      const cards = featureType
        ? EXECUTION_MODE_CARDS
        : EXECUTION_MODE_CARDS.filter((card) => card.mode !== 'auto');
      return cards.map((card) => ({
        id: `execution-mode-${card.mode}`,
        label: card.label,
        description: card.description,
        filterText: [card.label, card.description].filter(Boolean).join(' '),
        searchAliases: getQuickPanelSearchAliases(card.label, [
          card.label,
          card.description,
        ]),
        icon: null,
        isSelected: card.mode === currentMode,
        disabled: isAgentLoading || isUpdateLoading,
        action: (options) => {
          // info 关闭当前面板后持久化执行模式
          options.context.close();
          void handleSelectMode(card.mode);
        },
      }));
    },
    [currentMode, featureType, handleSelectMode, isAgentLoading, isUpdateLoading],
  );

// info 创建执行模式启动器
// info sources 仅 root-panel:避免 launcher 出现在自定义工具栏候选覆盖 custom tool 的 disabled 门控
// info unifiedPanelControl.open({launcherId}) 经 getLaunchers()(无 source 过滤)仍可找到本 launcher
const executionModeLauncher = useMemo<ComposerToolLauncher>(
  () => ({
    id: EXECUTION_MODE_LAUNCHER_ID,
    kind: 'panel',
    sources: ['root-panel'] as const,
    order: 85,
    label: '执行模式',
    description: '切换 Claude SDK 执行模式',
    icon: React.createElement(Shield, { size: 18 }),
    action: ({ quickPanel, parentPanel, queryAnchor, triggerInfo }) => {
      quickPanel.open({
        title: '执行模式',
        list: modeItems,
        symbol: EXECUTION_MODE_LAUNCHER_ID,
        parentPanel,
        queryAnchor,
        triggerInfo: triggerInfo ?? { type: 'button' },
      });
    },
  }),
  [modeItems],
);

  // info 注册 launcher(无 agent 时不注册)
  useEffect(() => {
    if (!agentId) return;
    return launcher.registerLaunchers([executionModeLauncher]);
  }, [agentId, executionModeLauncher, launcher]);

  return null;
};

// info 执行模式工具定义
// info 仅 chat 作用域:agent 作用域已有 permissionModeTool 提供权限模式切换
const executionModeTool = defineTool({
  key: 'execution_mode',
  label: '执行模式',

  visibleInScopes: ['chat'],

  composer: {
    runtime: ({ context }) => {
      return <ExecutionModeToolRuntime context={context} />;
    },
  },
});

export default executionModeTool;
