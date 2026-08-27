// info Chat 对话控件组件
// info 聊天场景的上下文控件（助手选择器、模型选择器、知识库、网络搜索等）
// info 参考 ChatConversationControls.tsx 设计

import React, { useCallback, useMemo, useState } from 'react';
import { Button, Popover, Select, Tooltip } from 'antd';
import { Bot, ChevronDown } from 'lucide-react';

import {
  COMPOSER_BELOW_SELECTOR_BUTTON_CLASS,
  COMPOSER_ICON_ONLY_LABEL_CLASS,
  COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  COMPOSER_SELECTOR_BUTTON_CLASS,
} from '../shared/ComposerControlScaffolding';

// info 简易 class 名拼接工具
const cn = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter(Boolean).join(' ');

// info 模型接口
interface Model {
  // info 模型 ID
  id: string;
  // info 模型名称
  name: string;
  // info 提供者 ID
  providerId?: string;
  // info 归属提供商展示名（优先于 providerId 映射，用于区分 custom/ollama 多账户）
  providerName?: string;
}

// info 提供者接口
interface Provider {
  // info 提供者 ID
  id: string;
  // info 提供者名称
  name: string;
}

// info 助手选项接口
export interface AssistantOption {
  // info 助手 ID
  id: string;
  // info 助手名称
  name: string;
  // info 助手头像（emoji）
  avatar?: string;
}

// info 获取字符串中的前导 emoji
function getLeadingEmoji(name: string): string | undefined {
  const emojiRegex = /^(\p{Emoji_Presentation}|\p{Emoji}\uFE0F)/u;
  const match = name.match(emojiRegex);
  return match ? match[0] : undefined;
}

// info 显示 Emoji 图标组件
const EmojiIcon: React.FC<{ emoji: string; size?: number }> = ({
  emoji,
  size = 20,
}) => {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        fontSize: size - 4,
        flexShrink: 0,
      }}
    >
      {emoji}
    </span>
  );
};

// info 模型头像组件
const ModelAvatar: React.FC<{ model: Model; size?: number }> = ({
  model,
  size = 20,
}) => {
  const initial = model.name.charAt(0).toUpperCase();
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: '50%',
        backgroundColor: '#f0f0f0',
        fontSize: size * 0.55,
        fontWeight: 600,
        color: '#666',
        flexShrink: 0,
      }}
    >
      {initial}
    </span>
  );
};

// info 已选模型触发器组件
// info 显示已选模型列表，支持多选时的弹出面板
const SelectedModelsTrigger: React.FC<{
  className?: string;
  disabled?: boolean;
  iconOnly?: boolean;
  models: Model[];
  assistantModel?: Model;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  providers: Provider[];
  fallbackLabel: string;
  suppressSelectionPopover?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onModelsChange: (models: Model[]) => void;
  onRestore: () => void;
}> = ({
  className,
  disabled = false,
  iconOnly = false,
  models,
  fallbackLabel,
  onRestore,
}) => {
  const singleModel = models.length === 1 ? models[0] : undefined;
  const label = singleModel
    ? singleModel.name
    : models.length > 1
      ? `${models.length} models`
      : fallbackLabel;
  const hasVisibleIcon = models.length > 0;

  return (
    <Button
      type="text"
      size="small"
      disabled={disabled}
      className={cn(
        className,
        iconOnly && hasVisibleIcon && 'w-8 justify-center px-0',
      )}
      style={{ minWidth: 0 }}
      onClick={onRestore}
    >
      {models.length > 1 ? (
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flexShrink: 0,
          }}
        >
          {models.map((model) => (
            <span key={model.id} style={{ flexShrink: 0 }}>
              <ModelAvatar model={model} size={20} />
            </span>
          ))}
        </span>
      ) : (
        <>
          {singleModel ? <ModelAvatar model={singleModel} size={20} /> : null}
          <span
            className={cn(
              'truncate',
              iconOnly && singleModel && COMPOSER_ICON_ONLY_LABEL_CLASS,
            )}
          >
            {label}
          </span>
        </>
      )}
      <ChevronDown
        size={14}
        aria-hidden
        className={cn(
          'text-muted-foreground',
          iconOnly && hasVisibleIcon && 'hidden',
        )}
      />
    </Button>
  );
};

// info Chat 对话控件 Props
export interface ChatConversationControlsProps {
  // info 助手 ID
  assistantId: string | null;
  // info 助手名称
  assistantName: string;
  // info 助手 emoji
  assistantEmoji?: string;
  // info 当前模型
  model?: Model;
  // info 模型是否加载中
  modelPending?: boolean;
  // info 提供者列表
  providers: Provider[];
  // info 已提及模型列表
  mentionedModels: Model[];
  // info 模型选择器当前值
  mentionedModelSelectorValue: Model[];
  // info 锁定的已提及模型
  lockedMentionedModels: Model[];
  // info 多选模式是否启用
  mentionedModelMultiSelectMode: boolean;
  // info 选择模型提示文本
  selectModelLabel: string;
  // info 可切换模型列表（模型选择器选项来源）
  modelOptions?: Model[];
  // info 是否使用提及模型选择器
  useMentionedModelSelector?: boolean;
  // info 可切换助手列表（存在时助手按钮弹出选择器）
  assistantOptions?: AssistantOption[];
  // info 是否自动选择创建的助手
  shouldAutoSelectCreatedAssistant: boolean;
  // info 控件显示侧
  side: 'top' | 'bottom';
  // info 是否仅显示图标
  iconOnly?: boolean;
  // info 对话框关闭后自动聚焦回调
  onDialogCloseAutoFocus?: () => void;
  // info 助手变更回调
  onAssistantChange: (assistantId: string | null) => void | Promise<void>;
  // info 模型选择回调
  onModelSelect: (model: Model | undefined) => void;
  // info 提及模型选择回调
  onMentionedModelsSelect: (models: Model[]) => void;
  // info 多选模式切换回调
  onMentionedModelMultiSelectModeChange: (enabled: boolean) => void;
  // info 恢复模型选择器回调
  onMentionedModelSelectorRestore: () => void;
}

// info Chat 对话控件组件
// info 提供助手选择器、模型选择器、已提及模型触发器等上下文控件
export const ChatConversationControls: React.FC<
  ChatConversationControlsProps
> = ({
  assistantName,
  assistantEmoji,
  assistantOptions,
  model,
  modelPending,
  providers,
  mentionedModels,
  mentionedModelSelectorValue,
  lockedMentionedModels,
  mentionedModelMultiSelectMode,
  selectModelLabel,
  modelOptions,
  useMentionedModelSelector,
  side,
  iconOnly = false,
  onAssistantChange,
  onMentionedModelsSelect,
}) => {
  // info 助手图标
  const assistantIcon = assistantEmoji || getLeadingEmoji(assistantName);
  // info 助手选择器打开状态
  const [assistantSelectorOpen, setAssistantSelectorOpen] = useState(false);
  // info 触发器样式
  const triggerClassName =
    side === 'bottom'
      ? COMPOSER_BELOW_SELECTOR_BUTTON_CLASS
      : COMPOSER_SELECTOR_BUTTON_CLASS;
  // info 紧凑触发器样式
  const compactTriggerClassName = cn(
    triggerClassName,
    iconOnly && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  );
  // info 标签样式
  const labelClassName = cn(
    'truncate',
    iconOnly && COMPOSER_ICON_ONLY_LABEL_CLASS,
  );
  // info 模型触发器样式
  const modelTriggerClassName = cn(
    triggerClassName,
    iconOnly && model && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  );
  // info 模型标签样式
  const modelLabelClassName = cn(
    'truncate',
    iconOnly && model && COMPOSER_ICON_ONLY_LABEL_CLASS,
  );
  // info 是否锁定提及模型选择器
  const isMentionedModelSelectorLocked = lockedMentionedModels.length > 1;
  // info 已选提及模型
  const selectedMentionedModels = isMentionedModelSelectorLocked
    ? lockedMentionedModels
    : useMentionedModelSelector
      ? mentionedModelSelectorValue
      : mentionedModels;
  // info 提及模型触发器样式
  const mentionedModelTriggerClassName = cn(
    triggerClassName,
    iconOnly &&
      selectedMentionedModels.length > 0 &&
      COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  );
  // info 模型标签
  const modelLabel = model ? model.name : selectModelLabel;
  // info 提及模型选择器打开状态
  const [mentionedModelSelectorOpen, setMentionedModelSelectorOpen] =
    useState(false);
  // info 供应商 id → 名称映射（供模型选择器 label 展示归属提供商，避免不同供应商同模型 ID 混淆）
  const providerNameById = useMemo(
    () =>
      new Map(
        (providers ?? []).map((provider) => [provider.id, provider.name]),
      ),
    [providers],
  );

  // info 处理模型选择
  const handleMentionedModelSelect = useCallback(
    (nextModels: Model[]) => {
      onMentionedModelsSelect(nextModels);
    },
    [onMentionedModelsSelect],
  );

  // info 处理助手选择
  const handleAssistantSelect = useCallback(
    (nextAssistantId: string) => {
      setAssistantSelectorOpen(false);
      void onAssistantChange(nextAssistantId);
    },
    [onAssistantChange],
  );

  // info 助手选择器内容（可切换助手列表）
  const assistantSelectorContent = useMemo(() => {
    const options = assistantOptions ?? [];
    if (options.length === 0) {
      return (
        <div className="px-3 py-2 text-sm text-[var(--ant-color-text-quaternary)]">
          暂无可用助手
        </div>
      );
    }
    return (
      <div className="max-h-72 w-52 overflow-y-auto p-1">
        {options.map((option) => {
          const isCurrent =
            option.id === assistantName || option.name === assistantName;
          const icon = option.avatar || getLeadingEmoji(option.name);
          return (
            <button
              key={option.id}
              type="button"
              className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm ${
                isCurrent
                  ? 'bg-[var(--ant-color-fill-secondary)] font-medium'
                  : ''
              } hover:bg-[var(--ant-color-bg-text-hover)]`}
              onClick={() => handleAssistantSelect(option.id)}
            >
              <span className="flex size-5 shrink-0 items-center justify-center text-sm">
                {icon}
              </span>
              <span className="min-w-0 flex-1 truncate">{option.name}</span>
              {isCurrent ? (
                <span className="shrink-0 text-xs text-[var(--ant-color-primary)]">
                  ✓
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }, [assistantName, assistantOptions, handleAssistantSelect]);

  return (
    <>
      <Popover
        open={assistantSelectorOpen}
        onOpenChange={setAssistantSelectorOpen}
        placement="bottomLeft"
        content={assistantSelectorContent}
        trigger="click"
        arrow={false}
      >
        <Tooltip title={assistantName}>
          <Button
            type="text"
            size="small"
            className={compactTriggerClassName}
            icon={
              assistantIcon ? (
                <EmojiIcon emoji={assistantIcon} size={20} />
              ) : iconOnly ? (
                <Bot size={16} aria-hidden />
              ) : undefined
            }
          >
            <span className={cn('max-w-40', labelClassName)}>
              {assistantName}
            </span>
            <ChevronDown
              size={14}
              aria-hidden
              className={cn(iconOnly && 'hidden')}
            />
          </Button>
        </Tooltip>
      </Popover>
      {useMentionedModelSelector && isMentionedModelSelectorLocked ? (
        <SelectedModelsTrigger
          className={mentionedModelTriggerClassName}
          disabled
          iconOnly={iconOnly}
          models={selectedMentionedModels}
          assistantModel={model}
          providers={[]}
          fallbackLabel={selectModelLabel}
          suppressSelectionPopover
          onModelsChange={() => undefined}
          onRestore={() => undefined}
        />
      ) : useMentionedModelSelector ? (
        <Tooltip title={modelLabel}>
          <Select
            mode={mentionedModelMultiSelectMode ? 'multiple' : undefined}
            value={
              mentionedModelMultiSelectMode
                ? mentionedModelSelectorValue.map((m) => m.id)
                : mentionedModelSelectorValue[0]?.id
            }
            open={mentionedModelSelectorOpen}
            onDropdownVisibleChange={setMentionedModelSelectorOpen}
            onChange={(value) => {
              if (Array.isArray(value)) {
                // 多选模式：value 为数组，逐项映射为模型对象
                const models = value
                  .map((id) =>
                    mentionedModelSelectorValue.find((m) => m.id === id),
                  )
                  .filter((m): m is Model => m !== undefined);
                handleMentionedModelSelect(models);
              } else if (typeof value === 'string') {
                // 单选模式：value 为字符串，直接命中模型
                const nextModel = (modelOptions ?? mentionedModelSelectorValue).find(
                  (m) => m.id === value,
                );
                if (nextModel) handleMentionedModelSelect([nextModel]);
              }
            }}
            options={(modelOptions ?? mentionedModelSelectorValue).map((m) => ({
              value: m.id,
              label: m.providerId
                ? `${m.name} (${m.providerName ?? providerNameById.get(m.providerId) ?? m.providerId})`
                : m.name,
            }))}
            style={{ minWidth: 120 }}
            size="small"
            variant="borderless"
            placeholder={selectModelLabel}
          />
        </Tooltip>
      ) : (
        <Tooltip title={modelLabel}>
          <Button
            type="text"
            size="small"
            className={modelTriggerClassName}
            disabled={modelPending}
            icon={model ? <ModelAvatar model={model} size={20} /> : undefined}
          >
            <span className={cn('max-w-52', modelLabelClassName)}>
              {modelLabel}
            </span>
            <ChevronDown
              size={14}
              aria-hidden
              className={cn(iconOnly && model && 'hidden')}
            />
          </Button>
        </Tooltip>
      )}
    </>
  );
};
