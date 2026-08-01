// info 已选模型触发器组件
// info 显示已选模型列表，支持删除和恢复默认模型

import React, {
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, Popover, Tooltip } from 'antd';
import { ChevronDown, RotateCcw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// info 模型类型
interface Model {
  // info 模型 ID
  id: string;
  // info 模型名称
  name: string;
  // info 提供商 ID
  providerId: string;
  // info 上下文窗口大小
  contextWindow?: number;
  // info 模型标签
  tags?: string[];
}

// info 提供商类型
interface Provider {
  // info 提供商 ID
  id: string;
  // info 提供商名称
  name: string;
}

// info 模型显示标签
interface ModelDisplayTag {
  // info 标签文本
  label: string;
}

// info SelectedModelsTrigger 属性
export interface SelectedModelsTriggerProps {
  // info 已选模型列表
  models: Model[];
  // info 助手模型（用于恢复默认）
  assistantModel?: Model;
  // info 提供商列表
  providers: Provider[];
  // info 回退标签
  fallbackLabel: string;
  // info 是否仅显示图标
  iconOnly?: boolean;
  // info 是否禁止选择弹窗
  suppressSelectionPopover?: boolean;
  // info 模型变更回调
  onModelsChange: (models: Model[]) => void;
  // info 恢复默认回调
  onRestore: () => void;
  // info 样式类名
  className?: string;
  // info 无障碍标签
  'aria-label'?: string;
  // info 点击事件
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  // info 聚焦事件
  onFocus?: (event: FocusEvent<HTMLButtonElement>) => void;
  // info 指针进入事件
  onPointerEnter?: (event: PointerEvent<HTMLButtonElement>) => void;
  // info 指针离开事件
  onPointerLeave?: (event: PointerEvent<HTMLButtonElement>) => void;
}

// info 简单 className 合并工具
function cn(...classes: (string | undefined | false | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

// info 获取提供商显示名称
function getProviderDisplayName(provider: Provider | undefined): string | undefined {
  return provider?.name;
}

// info 获取模型显示标签
function getModelDisplayTags(model: Model): ModelDisplayTag[] {
  return (model.tags ?? []).map((tag) => ({ label: tag }));
}

// info 获取提供商名称
function getProviderName(model: Model, providers: Provider[]): string {
  const provider = providers.find((currentProvider) => currentProvider.id === model.providerId);
  return getProviderDisplayName(provider) || model.providerId;
}

// info 模型标签展示
function SelectedModelTags({ tags }: { tags: ModelDisplayTag[] }): React.ReactElement | null {
  if (tags.length === 0) return null;

  return (
    <span className="flex shrink-0 items-center gap-0.5">
      {tags.map((tag) => (
        <Tooltip key={tag.label} title={tag.label}>
          <span className="inline-flex h-3.5 min-w-3.5 items-center justify-center rounded px-1 py-px text-[10px] font-medium leading-3 bg-blue-50 text-blue-600">
            {tag.label.substring(0, 3)}
          </span>
        </Tooltip>
      ))}
    </span>
  );
}

// info 已选模型触发器
export const SelectedModelsTrigger: React.FC<SelectedModelsTriggerProps> = ({
  models,
  assistantModel,
  providers,
  fallbackLabel,
  iconOnly = false,
  suppressSelectionPopover = false,
  onModelsChange,
  onRestore,
  className,
  'aria-label': ariaLabel,
  onClick,
  onFocus,
  onPointerEnter,
  onPointerLeave,
}) => {
  const { t } = useTranslation();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const singleModel = models.length === 1 ? models[0] : undefined;
  const singleModelLabel = singleModel ? singleModel.name : fallbackLabel;
  const selectedModelsLabel = t('models.selection.selected_models');
  const hasSelectionPopover = models.length > 1;
  const canShowSelectionPopover = hasSelectionPopover && !suppressSelectionPopover;
  const hasVisibleTriggerIcon = models.length > 0;

  // info 构建提供商名称映射
  const modelProviderNames = useMemo(() => {
    return new Map(models.map((model) => [model.id, getProviderName(model, providers)]));
  }, [models, providers]);

  // info 清除关闭定时器
  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  // info 关闭选择弹窗
  const closeSelectionPopover = useCallback(() => {
    clearCloseTimer();
    setPopoverOpen(false);
  }, [clearCloseTimer]);

  // info 打开选择弹窗
  const openSelectionPopover = useCallback(() => {
    clearCloseTimer();
    if (canShowSelectionPopover) setPopoverOpen(true);
  }, [canShowSelectionPopover, clearCloseTimer]);

  // info 延迟关闭选择弹窗
  const scheduleSelectionPopoverClose = useCallback(() => {
    clearCloseTimer();
    if (!canShowSelectionPopover) return;

    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setPopoverOpen(false);
    }, 100);
  }, [canShowSelectionPopover, clearCloseTimer]);

  // info 弹窗开关变化
  const handlePopoverOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        openSelectionPopover();
      } else {
        closeSelectionPopover();
      }
    },
    [closeSelectionPopover, openSelectionPopover],
  );

  // info 当弹窗不可用时关闭
  useEffect(() => {
    if (!canShowSelectionPopover) closeSelectionPopover();
  }, [canShowSelectionPopover, closeSelectionPopover]);

  // info 清理定时器
  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  // info 移除模型
  const handleRemove = useCallback(
    (model: Model) => (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      onModelsChange(models.filter((currentModel) => currentModel.id !== model.id));
    },
    [models, onModelsChange],
  );

  // info 恢复默认
  const handleRestore = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      onRestore();
    },
    [onRestore],
  );

  // info 触发器点击
  const handleTriggerClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      closeSelectionPopover();
      onClick?.(event);
    },
    [closeSelectionPopover, onClick],
  );

  // info 触发器聚焦
  const handleTriggerFocus = useCallback(
    (event: FocusEvent<HTMLButtonElement>) => {
      onFocus?.(event);
      openSelectionPopover();
    },
    [onFocus, openSelectionPopover],
  );

  // info 触发器指针进入
  const handleTriggerPointerEnter = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      onPointerEnter?.(event);
      openSelectionPopover();
    },
    [onPointerEnter, openSelectionPopover],
  );

  // info 触发器指针离开
  const handleTriggerPointerLeave = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      onPointerLeave?.(event);
      scheduleSelectionPopoverClose();
    },
    [onPointerLeave, scheduleSelectionPopoverClose],
  );

  // info 弹窗内容
  const popoverContent = (
    <div className="w-82 max-w-[calc(100vw-2rem)]" data-testid="selected-models-popover">
      <div className="px-3 pt-2 pb-1 font-medium text-[11px] text-gray-400">
        {selectedModelsLabel}
      </div>
      {models.length > 0 ? (
        <div className="max-h-64 overflow-y-auto overflow-x-hidden" data-testid="selected-models-list">
          {models.map((model) => {
            const providerName = modelProviderNames.get(model.id) ?? model.providerId;
            const tags = getModelDisplayTags(model);
            const hasTags = tags.length > 0;
            const hasRightMeta = model.contextWindow != null;

            return (
              <div
                key={model.id}
                className="group mx-1.5 grid h-10.5 grid-cols-[18px_minmax(0,1fr)_auto_auto] items-start gap-x-2 rounded-md px-2 py-[5px] transition-colors hover:bg-gray-50"
                data-testid={`selected-model-row-${model.id}`}>
                <div className="flex h-8 w-4.5 shrink-0 items-center justify-center">
                  <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gray-200 text-[10px] font-medium text-gray-600">
                    {model.name.charAt(0).toUpperCase()}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex h-4 min-w-0 items-center">
                    <span className="truncate font-medium text-[12px] leading-4">{model.name}</span>
                  </div>
                  <div
                    className={cn(
                      'mt-0.5 flex h-3.5 min-w-0 items-center gap-1.5 text-[11px] leading-3.5',
                      !hasTags && 'invisible',
                    )}>
                    {hasTags ? <SelectedModelTags tags={tags} /> : null}
                  </div>
                </div>
                <div className="grid max-w-24 shrink-0 justify-items-end">
                  <span className="h-4 max-w-24 truncate text-[11px] text-gray-400 leading-4">
                    {providerName}
                  </span>
                  <span
                    className={cn(
                      'mt-0.5 h-3.5 max-w-24 truncate text-[11px] text-gray-400 leading-3.5',
                      !hasRightMeta && 'invisible',
                    )}>
                    {hasRightMeta ? t('models.selection.context_window', { count: model.contextWindow }) : null}
                  </span>
                </div>
                <div className="flex h-8 w-0 items-center justify-center overflow-hidden opacity-0 transition-[width,opacity] focus-within:w-4 focus-within:opacity-100 group-hover:w-4 group-hover:opacity-100">
                  <Button
                    type="text"
                    size="small"
                    aria-label={t('models.selection.remove_model', { name: model.name })}
                    className="!h-4 !w-4 !min-h-4 !p-0 !rounded"
                    onClick={handleRemove(model)}>
                    <X className="size-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      <div className="mt-1 border-t border-gray-100 px-1.5 pt-1 pb-1">
        <Button
          type="text"
          size="small"
          className="!h-7 !w-full !justify-start !gap-2 !px-2 !text-xs"
          onClick={handleRestore}>
          <RotateCcw className="size-3.5" />
          <span>{t('models.selection.restore_default')}</span>
          {assistantModel ? (
            <span className="ml-auto truncate text-gray-400">{assistantModel.name}</span>
          ) : null}
        </Button>
      </div>
    </div>
  );

  return (
    <Popover
      open={canShowSelectionPopover ? popoverOpen : false}
      onOpenChange={handlePopoverOpenChange}
      placement="bottomLeft"
      trigger="click"
      content={popoverContent}
      overlayClassName="!p-0 !rounded-lg"
      overlayStyle={{ padding: 0 }}>
      <Button
        type="text"
        size="small"
        className={cn(className, 'min-w-0', iconOnly && hasVisibleTriggerIcon && '!w-8 !justify-center !px-0')}
        aria-label={ariaLabel ?? selectedModelsLabel}
        onClick={handleTriggerClick}
        onFocus={handleTriggerFocus}
        onPointerEnter={handleTriggerPointerEnter}
        onPointerLeave={handleTriggerPointerLeave}>
        {models.length > 1 ? (
          <span className="flex shrink-0 items-center gap-1" data-testid="selected-models-trigger-icons">
            {models.map((model) => (
              <span key={model.id} className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-200 text-[10px] font-medium text-gray-600">
                {model.name.charAt(0).toUpperCase()}
              </span>
            ))}
          </span>
        ) : (
          <>
            {singleModel ? (
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-200 text-[10px] font-medium text-gray-600">
                {singleModel.name.charAt(0).toUpperCase()}
              </span>
            ) : null}
            <span className={cn('max-w-52 truncate', iconOnly && singleModel && 'sr-only')}>
              {singleModelLabel}
            </span>
          </>
        )}
        <ChevronDown
          size={14}
          aria-hidden
          className={cn('text-gray-400', iconOnly && hasVisibleTriggerIcon && 'hidden')}
        />
      </Button>
    </Popover>
  );
};

SelectedModelsTrigger.displayName = 'SelectedModelsTrigger';