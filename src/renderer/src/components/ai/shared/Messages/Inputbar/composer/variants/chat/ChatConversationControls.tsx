// info Chat 对话控件组件
// info 聊天场景的上下文控件（助手选择器、模型选择器、知识库、网络搜索等）
// info 基于 Cherry Studio ChatConversationControls.tsx 设计迁移

import React, { useCallback, useState } from 'react';
import { Button, Select, Tooltip } from 'antd';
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
}

// info 提供者接口
interface Provider {
  // info 提供者 ID
  id: string;
  // info 提供者名称
  name: string;
}

// info 获取字符串中的前导 emoji
function getLeadingEmoji(name: string): string | undefined {
  const emojiRegex = /^(\p{Emoji_Presentation}|\p{Emoji}\uFE0F)/u;
  const match = name.match(emojiRegex);
  return match ? match[0] : undefined;
}

// info 显示 Emoji 图标组件
const EmojiIcon: React.FC<{ emoji: string; size?: number }> = ({ emoji, size = 20 }) => {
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
      }}>
      {emoji}
    </span>
  );
};

// info 模型头像组件
const ModelAvatar: React.FC<{ model: Model; size?: number }> = ({ model, size = 20 }) => {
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
      }}>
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
  const label = singleModel ? singleModel.name : (models.length > 1 ? `${models.length} models` : fallbackLabel);
  const hasVisibleIcon = models.length > 0;

  return (
    <Button
      type="text"
      size="small"
      disabled={disabled}
      className={cn(className, iconOnly && hasVisibleIcon && 'w-8 justify-center px-0')}
      style={{ minWidth: 0 }}
      onClick={onRestore}>
      {models.length > 1 ? (
        <span style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {models.map((model) => (
            <span key={model.id} style={{ flexShrink: 0 }}>
              <ModelAvatar model={model} size={20} />
            </span>
          ))}
        </span>
      ) : (
        <>
          {singleModel ? <ModelAvatar model={singleModel} size={20} /> : null}
          <span className={cn('truncate', iconOnly && singleModel && COMPOSER_ICON_ONLY_LABEL_CLASS)}>
            {label}
          </span>
        </>
      )}
      <ChevronDown
        size={14}
        aria-hidden
        className={cn('text-muted-foreground', iconOnly && hasVisibleIcon && 'hidden')}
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
  // info 是否使用提及模型选择器
  useMentionedModelSelector?: boolean;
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
export const ChatConversationControls: React.FC<ChatConversationControlsProps> = ({
  assistantName,
  assistantEmoji,
  model,
  modelPending,
  mentionedModels,
  mentionedModelSelectorValue,
  lockedMentionedModels,
  mentionedModelMultiSelectMode,
  selectModelLabel,
  useMentionedModelSelector,
  side,
  iconOnly = false,
  onMentionedModelsSelect,
}) => {
  // info 助手图标
  const assistantIcon = assistantEmoji || getLeadingEmoji(assistantName);
  // info 触发器样式
  const triggerClassName = side === 'bottom' ? COMPOSER_BELOW_SELECTOR_BUTTON_CLASS : COMPOSER_SELECTOR_BUTTON_CLASS;
  // info 紧凑触发器样式
  const compactTriggerClassName = cn(triggerClassName, iconOnly && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS);
  // info 标签样式
  const labelClassName = cn('truncate', iconOnly && COMPOSER_ICON_ONLY_LABEL_CLASS);
  // info 模型触发器样式
  const modelTriggerClassName = cn(triggerClassName, iconOnly && model && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS);
  // info 模型标签样式
  const modelLabelClassName = cn('truncate', iconOnly && model && COMPOSER_ICON_ONLY_LABEL_CLASS);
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
    iconOnly && selectedMentionedModels.length > 0 && COMPOSER_ICON_ONLY_SELECTOR_BUTTON_CLASS,
  );
  // info 模型标签
  const modelLabel = model ? model.name : selectModelLabel;
  // info 提及模型选择器打开状态
  const [mentionedModelSelectorOpen, setMentionedModelSelectorOpen] = useState(false);

  // info 处理模型选择
  const handleMentionedModelSelect = useCallback(
    (nextModels: Model[]) => {
      onMentionedModelsSelect(nextModels);
    },
    [onMentionedModelsSelect],
  );

  return (
    <>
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
          }>
          <span className={cn('max-w-40', labelClassName)}>{assistantName}</span>
          <ChevronDown size={14} aria-hidden className={cn(iconOnly && 'hidden')} />
        </Button>
      </Tooltip>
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
                const models = value
                  .map((id) => mentionedModelSelectorValue.find((m) => m.id === id))
                  .filter((m): m is Model => m !== undefined);
                handleMentionedModelSelect(models);
              }
            }}
            options={mentionedModelSelectorValue.map((m) => ({
              value: m.id,
              label: m.name,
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
            icon={model ? <ModelAvatar model={model} size={20} /> : undefined}>
            <span className={cn('max-w-52', modelLabelClassName)}>{modelLabel}</span>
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