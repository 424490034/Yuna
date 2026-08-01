// info Agent 对话控制组件
// info 提供 Agent 会话的 Agent 选择器、模型选择器和工作区选择器

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Tooltip } from 'antd';
import { Bot, ChevronDown, CircleSlash, Folder, Sparkles, TriangleAlert, X } from 'lucide-react';

import {
  COMPOSER_BELOW_SELECTOR_BUTTON_CLASS,
  COMPOSER_ICON_ONLY_LABEL_CLASS,
  COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  COMPOSER_SELECTOR_BUTTON_CLASS,
} from '../shared/ComposerControlScaffolding';
import { AgentLabel } from './AgentLabel';

// info 简易 class 名拼接工具
const cn = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter(Boolean).join(' ');

// info Agent 工作区实体类型
interface AgentWorkspaceEntity {
  type: 'system' | 'user';
  id?: string;
  name?: string;
  path?: string;
}

// info Agent 实体类型
interface AgentEntity {
  id: string;
  name?: string;
  configuration?: { icon?: string; avatar?: string; name?: string } | null;
}

// info 模型类型
interface Model {
  id: string;
  name: string;
  provider?: string;
}

// info Agent 对话工作区类型
export type AgentConversationWorkspace = Pick<AgentWorkspaceEntity, 'type'> &
  Partial<Pick<AgentWorkspaceEntity, 'id' | 'name' | 'path'>>;

// info Agent 对话控制 Props
export interface AgentConversationControlsProps {
  // info 当前 Agent
  agent?: AgentEntity;
  // info 当前模型
  model?: Model;
  // info 当前工作区
  workspace?: AgentConversationWorkspace | null;
  // info 工作区 ID
  workspaceId?: string | null;
  // info 工作区切换中
  workspaceChanging?: boolean;
  // info 工作区警告信息
  workspaceWarning?: string;
  // info 选择 Agent 标签
  selectAgentLabel: string;
  // info 选择模型标签
  selectModelLabel: string;
  // info 选择工作区标签
  selectWorkspaceLabel: string;
  // info Agent 切换中
  agentChanging?: boolean;
  // info 是否自动选择创建的 Agent
  shouldAutoSelectCreatedAgent: boolean;
  // info 控件位置
  side: 'top' | 'bottom';
  // info 是否仅图标模式
  iconOnly?: boolean;
  // info Agent 触发模式
  agentTriggerMode: 'selector' | 'edit';
  // info 是否可更改模型
  canChangeModel: boolean;
  // info Agent 变更回调
  onAgentChange: (agentId: string | null) => void | Promise<void>;
  // info 模型选择回调
  onModelSelect: (model: Model | undefined) => void;
  // info 工作区变更回调
  onWorkspaceChange?: (workspaceId: string | null) => void | Promise<void>;
  // info 模型过滤函数
  modelFilter?: (model: Model) => boolean;
  // info Agent 对话框关闭自动聚焦回调
  onAgentDialogCloseAutoFocus?: () => void;
}

// info Agent 选择器控件
function AgentControl({
  agent,
  selectAgentLabel,
  agentChanging,
  side,
  iconOnly = false,
  agentTriggerMode,
}: Pick<
  AgentConversationControlsProps,
  | 'agent'
  | 'selectAgentLabel'
  | 'agentChanging'
  | 'side'
  | 'iconOnly'
  | 'agentTriggerMode'
>) {
  const baseTriggerClassName =
    side === 'bottom' ? COMPOSER_BELOW_SELECTOR_BUTTON_CLASS : COMPOSER_SELECTOR_BUTTON_CLASS;
  const triggerClassName = cn(baseTriggerClassName, iconOnly && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS);
  const labelClassName = cn('truncate', iconOnly && COMPOSER_ICON_ONLY_LABEL_CLASS);
  const chevronClassName = cn('text-muted-foreground', iconOnly && 'hidden');

  // info Agent 选择占位按钮
  return (
    <Button
      type="text"
      size="small"
      className={triggerClassName}
      disabled={agentChanging}>
      {agent ? (
        <AgentLabel
          agent={agent}
          avatarSize={20}
          classNames={{
            name: cn('max-w-40 text-xs', iconOnly && COMPOSER_ICON_ONLY_LABEL_CLASS),
            container: 'gap-1.5',
          }}
        />
      ) : (
        <>
          {iconOnly ? <Bot size={20} aria-hidden /> : null}
          <span className={cn('max-w-40 text-muted-foreground', labelClassName)}>
            {selectAgentLabel}
          </span>
        </>
      )}
      {agentTriggerMode === 'selector' ? (
        <ChevronDown size={14} className={chevronClassName} />
      ) : null}
    </Button>
  );
}

// info 模型选择器控件
function ModelControl({
  model,
  selectModelLabel,
  canChangeModel,
  side,
  iconOnly = false,
}: Pick<
  AgentConversationControlsProps,
  'model' | 'selectModelLabel' | 'canChangeModel' | 'side' | 'iconOnly'
>) {
  const baseTriggerClassName =
    side === 'bottom' ? COMPOSER_BELOW_SELECTOR_BUTTON_CLASS : COMPOSER_SELECTOR_BUTTON_CLASS;
  const triggerClassName = cn(
    baseTriggerClassName,
    iconOnly && model && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  );
  const labelClassName = cn('truncate', iconOnly && model && COMPOSER_ICON_ONLY_LABEL_CLASS);
  const modelLabel = model ? model.name : selectModelLabel;

  return (
    <Button
      type="text"
      size="small"
      className={triggerClassName}
      disabled={!canChangeModel}>
      {model ? (
        <span className="flex size-5 shrink-0 items-center justify-center">
          <Sparkles size={20} aria-hidden className="text-muted-foreground" />
        </span>
      ) : (
        <Sparkles size={20} aria-hidden className="text-muted-foreground" />
      )}
      <span
        className={cn(
          'max-w-40 text-xs',
          canChangeModel ? (model ? 'text-foreground' : 'text-muted-foreground') : undefined,
          labelClassName,
        )}>
        {modelLabel}
      </span>
      <ChevronDown
        size={14}
        aria-hidden
        className={cn('text-muted-foreground', iconOnly && model && 'hidden')}
      />
    </Button>
  );
}

// info 工作区选择器控件
function WorkspaceControl({
  workspace,
  workspaceChanging,
  workspaceWarning,
  selectWorkspaceLabel,
  side,
  iconOnly = false,
  onWorkspaceChange,
}: Pick<
  AgentConversationControlsProps,
  | 'workspace'
  | 'workspaceChanging'
  | 'workspaceWarning'
  | 'selectWorkspaceLabel'
  | 'side'
  | 'iconOnly'
  | 'onWorkspaceChange'
>) {
  const { t } = useTranslation();
  const baseTriggerClassName =
    side === 'bottom' ? COMPOSER_BELOW_SELECTOR_BUTTON_CLASS : COMPOSER_SELECTOR_BUTTON_CLASS;
  const hasWarning = Boolean(workspaceWarning);
  const isSystemWorkspace = workspace?.type === 'system';
  const workspaceLabel = isSystemWorkspace
    ? t('agent.session.workspace_selector.no_project')
    : (workspace?.name ?? selectWorkspaceLabel);
  const canQuickClearWorkspace = Boolean(onWorkspaceChange && workspace && !iconOnly);

  // info 清除工作区回调
  const handleClearWorkspace = useCallback(
    (event: React.MouseEvent) => {
      const target = event.target as Element | null;
      if (!canQuickClearWorkspace || !target?.closest('[data-clear-workspace-button]')) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      if (!workspaceChanging) {
        void onWorkspaceChange?.(null);
      }
    },
    [canQuickClearWorkspace, workspaceChanging, onWorkspaceChange],
  );

  const trigger = (
    <Button
      type="text"
      size="small"
      className={cn(
        baseTriggerClassName,
        'group',
        'relative',
        iconOnly && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
        hasWarning && 'text-warning hover:text-warning',
      )}
      disabled={!onWorkspaceChange || workspaceChanging}
      onClick={handleClearWorkspace}>
      {hasWarning ? (
        <TriangleAlert size={20} aria-hidden />
      ) : isSystemWorkspace ? (
        <CircleSlash size={20} aria-hidden className="text-muted-foreground" />
      ) : (
        <span className="relative flex size-5 shrink-0 items-center justify-center">
          <Folder
            size={20}
            aria-hidden
            className={cn(
              'shrink-0 text-muted-foreground transition-all duration-200',
              canQuickClearWorkspace && 'group-hover:scale-75 group-hover:opacity-0',
            )}
          />
          {canQuickClearWorkspace && (
            <Tooltip title={t('agent.session.workspace_selector.no_project')} placement="top">
              <span
                data-clear-workspace-button
                data-testid="clear-workspace-button"
                aria-hidden
                className={cn(
                  'pointer-events-none absolute inset-0 z-10 flex scale-75 items-center justify-center rounded-full bg-transparent text-muted-foreground opacity-0 transition-all duration-200 hover:bg-muted-foreground/25 hover:text-foreground active:scale-95',
                  'group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100',
                  workspaceChanging && 'cursor-not-allowed opacity-50',
                )}
                onMouseDown={(event) => event.preventDefault()}
                onPointerDown={(event) => event.preventDefault()}>
                <X size={10} className="stroke-[2.5]" />
              </span>
            </Tooltip>
          )}
        </span>
      )}
      <span className={cn('max-w-40 truncate', iconOnly && COMPOSER_ICON_ONLY_LABEL_CLASS)}>
        {workspaceLabel}
      </span>
      {onWorkspaceChange ? (
        <ChevronDown size={14} aria-hidden className={cn('text-muted-foreground', iconOnly && 'hidden')} />
      ) : null}
    </Button>
  );

  if (!hasWarning) {
    return trigger;
  }

  return <Tooltip title={workspaceWarning}>{trigger}</Tooltip>;
}

// info Agent 对话控件
export function AgentConversationControls(props: AgentConversationControlsProps) {
  return (
    <>
      <AgentControl {...props} />
      <ModelControl {...props} />
      <WorkspaceControl {...props} />
    </>
  );
}