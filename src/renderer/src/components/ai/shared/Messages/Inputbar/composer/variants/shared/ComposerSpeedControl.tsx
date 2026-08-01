// info Composer 速度控件组件
// info 提供推理强度（reasoning effort）选择与快速模式切换
// info 基于 Cherry Studio ComposerSpeedControl.tsx 迁移适配

import React, { useMemo } from 'react';
import { Button, Popover, Radio, Slider } from 'antd';
import { ChevronDown, Gauge, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// info 推理选项类型
export type ThinkingOption = 'default' | 'none' | 'auto' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

// info 模型类型（简化版）
interface Model {
  // info 模型 ID
  id: string;
  // info 推理配置
  reasoning?: {
    // info 可用的推理强度选项
    effortOptions?: readonly ThinkingOption[];
    // info 默认推理强度
    defaultEffort?: ThinkingOption;
  };
  // info 是否支持快速模式
  supportsFastMode?: boolean;
}

// info 推理强度滑块顺序
const SLIDER_EFFORT_ORDER: readonly ThinkingOption[] = [
  'default',
  'none',
  'auto',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

// info 推理强度标签翻译键
const EFFORT_LABEL_KEYS: Record<ThinkingOption, string> = {
  default: 'assistants.settings.reasoning_effort.default',
  none: 'assistants.settings.reasoning_effort.off',
  minimal: 'assistants.settings.reasoning_effort.minimal',
  low: 'assistants.settings.reasoning_effort.low',
  medium: 'assistants.settings.reasoning_effort.medium',
  high: 'assistants.settings.reasoning_effort.high',
  xhigh: 'assistants.settings.reasoning_effort.xhigh',
  max: 'assistants.settings.reasoning_effort.max',
  auto: 'assistants.settings.reasoning_effort.auto',
};

// info 推导模型可用的推理选项（简化版）
// info 后续与后端 Provider 集成后替换为真实实现
const deriveThinkingOptions = (model: Model): readonly ThinkingOption[] | undefined => {
  return model?.reasoning?.effortOptions as readonly ThinkingOption[] | undefined;
};

// info 保持提交的推理强度选择有效，不改变 Provider 的 Default 语义
export function resolveComposerReasoningEffort(model: Model, effort: ThinkingOption): ThinkingOption {
  const reasoningOptions = deriveThinkingOptions(model) ?? [];

  return reasoningOptions.includes(effort) ? effort : 'default';
}

// info Composer 速度控件属性
interface ComposerSpeedControlProps {
  // info 当前模型
  model: Model;
  // info 当前推理强度
  reasoningEffort: ThinkingOption;
  // info 是否快速模式
  fastMode: boolean;
  // info 推理强度变更回调
  onReasoningEffortChange: (effort: ThinkingOption) => void;
  // info 快速模式变更回调
  onFastModeChange: (enabled: boolean) => void;
}

// info Composer 速度控件
// info 提供推理强度滑块 / 单选 + 快速模式切换按钮
export function ComposerSpeedControl({
  model,
  reasoningEffort,
  fastMode,
  onReasoningEffortChange,
  onFastModeChange,
}: ComposerSpeedControlProps) {
  const { t } = useTranslation();

  // info 计算模型支持的推理选项
  const reasoningOptions = useMemo(() => {
    const declaredEfforts = new Set(deriveThinkingOptions(model) ?? []);
    return SLIDER_EFFORT_ORDER.filter((effort) => declaredEfforts.has(effort));
  }, [model]);

  // info 滑块适用的推理选项（排除 default）
  const sliderEfforts: ThinkingOption[] = reasoningOptions.filter((effort) => effort !== 'default');

  // info 是否支持推理强度选择
  const supportsReasoning = reasoningOptions.length > 1;

  // info 是否显示滑块（排除 none 和 auto 后仍有 2 个以上选项）
  const showEffortSlider = sliderEfforts.filter((effort) => effort !== 'none' && effort !== 'auto').length > 1;

  // info 是否支持快速模式
  const supportsFast = model.supportsFastMode === true;

  if (!supportsReasoning && !supportsFast) return null;

  // info 模型变更时由 Composer 的 effect 负责调和，此处保留 Provider Default 语义
  const effectiveReasoningEffort = resolveComposerReasoningEffort(model, reasoningEffort);
  const selectedOption = supportsReasoning ? effectiveReasoningEffort : undefined;
  const defaultSliderEffort = model.reasoning?.defaultEffort;

  // info 滑块选中值
  const sliderSelection =
    effectiveReasoningEffort === 'default' &&
    defaultSliderEffort !== undefined &&
    sliderEfforts.includes(defaultSliderEffort)
      ? defaultSliderEffort
      : effectiveReasoningEffort;

  // info 滑块当前索引
  const selectedIndex = sliderSelection === 'default' ? -1 : sliderEfforts.indexOf(sliderSelection);
  const currentIndex = selectedIndex >= 0 ? selectedIndex : 0;

  // info 显示的推理强度
  const displayedEffort = showEffortSlider ? effectiveReasoningEffort : selectedOption;

  // info 推理强度标签
  const effortLabel = displayedEffort ? t(EFFORT_LABEL_KEYS[displayedEffort]) : '';

  // info 触发器按钮标签
  const triggerLabel = supportsReasoning ? effortLabel : fastMode ? t('agent.speed.fast') : t('agent.speed.label');

  // info 弹出面板内容
  const popoverContent = (
    <div className="w-56 overflow-hidden rounded-md text-xs">
      <div className="flex h-10 items-center px-2">
        {supportsReasoning ? (
          <div className="flex min-w-0 items-baseline gap-1 text-xs">
            <span className="shrink-0 text-gray-500">{t('agent.speed.effort')}:</span>
            <span data-testid="composer-effort-slider-label" aria-live="polite" className="truncate font-medium">
              {effortLabel}
            </span>
          </div>
        ) : (
          <span className="text-gray-500">{t('agent.speed.label')}</span>
        )}
        {supportsFast ? (
          <Button
            type="text"
            size="small"
            className="ml-auto"
            aria-label={t('agent.speed.fast')}
            aria-pressed={fastMode}
            onClick={() => onFastModeChange(!fastMode)}
            icon={<Zap size={14} fill={fastMode ? 'currentColor' : 'none'} />}
          />
        ) : null}
      </div>
      {supportsReasoning && showEffortSlider ? (
        <div className="mx-2.5 mt-1 mb-2">
          <div className="flex items-center justify-between font-medium text-[11px]" aria-hidden="true">
            <span className="text-gray-500">{t('agent.speed.faster')}</span>
            <span className="text-blue-500">{t('agent.speed.smarter')}</span>
          </div>
          <div className="relative mt-1.5 h-8">
            <Slider
              value={currentIndex}
              min={0}
              max={sliderEfforts.length - 1}
              step={1}
              tooltip={{ formatter: () => effortLabel }}
              onChange={(index) => {
                const effort = sliderEfforts[index as number];
                if (effort) onReasoningEffortChange(effort);
              }}
            />
            <div className="pointer-events-none absolute inset-x-3 top-1/2 z-10 h-0">
              {sliderEfforts.map((effort, index) =>
                index === currentIndex ? null : (
                  <span
                    key={effort}
                    data-slot="composer-effort-step"
                    data-index={index}
                    className="-translate-x-1/2 -translate-y-1/2 absolute size-1 rounded-full bg-white"
                    style={{ left: `${(index / (sliderEfforts.length - 1)) * 100}%` }}
                  />
                ),
              )}
            </div>
          </div>
        </div>
      ) : supportsReasoning ? (
        <Radio.Group
          value={displayedEffort}
          aria-label={t('agent.speed.effort')}
          className="gap-0"
          onChange={(e) => onReasoningEffortChange(e.target.value as ThinkingOption)}
        >
          {reasoningOptions.map((effort) => (
            <label key={effort} className="flex h-8 cursor-pointer items-center gap-2 rounded-sm px-2 text-xs hover:bg-gray-100">
              <Radio value={effort} />
              <span>{t(EFFORT_LABEL_KEYS[effort])}</span>
            </label>
          ))}
        </Radio.Group>
      ) : null}
    </div>
  );

  return (
    <Popover
      content={popoverContent}
      trigger="click"
      placement="topRight"
    >
      <Button
        type="text"
        size="small"
        className="h-8 gap-1 rounded-md px-2.5 text-gray-500 text-xs hover:text-gray-900"
        aria-label={t('agent.speed.title')}
        icon={<Gauge size={14} className="shrink-0" />}
      >
        <span>{triggerLabel}</span>
        {supportsReasoning && fastMode && supportsFast ? <span>· {t('agent.speed.fast')}</span> : null}
        <ChevronDown size={13} className="shrink-0 text-gray-400" />
      </Button>
    </Popover>
  );
}