// info 配置编辑弹窗提交逻辑 hook（校验 + 模式剥离 + 模型元数据透传 + 模型能力字段组装）
import { useCallback } from 'react';
import { CLI_MAX_CONTEXT_TOKENS } from '../../../../../../../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../../../../../../../shared/utils/launchParameters';
import {
  hasClaudeDetailedModels,
  stripClaudeDetailedModels,
} from '../claudeModels';
import { useI18n } from '../../../../i18n';
import { parseRawConfig } from './configEdit.utils';
import type {
  ClaudeModelMode,
  ConfigEditModelMeta,
  ConfigEditSubmitInput,
} from './configEdit.types';

// info 提交 hook 入参
export interface UseConfigEditSubmitParams {
  // info 是否 Claude 工具（模型模式校验仅 Claude 生效）
  isClaudeTool: boolean;
  // info Claude 模型模式（common 主模型 / detailed 角色模型）
  claudeModelMode: ClaudeModelMode;
  // info 工具参数配置对象
  config: Record<string, unknown>;
  // info raw JSON 文本
  rawConfig: string;
  // info 选中的模型 id
  selectedModelId: string | null;
  // info 全量模型列表（提交时提取选中模型元数据）
  models: ConfigEditModelMeta[];
  // info 多模态开关值
  supportsImage: boolean;
  // info 1M 上下文开关值
  maxContext: boolean;
  // info 启动参数草稿值（非空且不安全时拦截提交）
  parameters: string;
  // info 提交回调（上层负责持久化 + 写配置文件）
  onSubmit: (input: ConfigEditSubmitInput) => Promise<void> | void;
  // info 校验错误提示 setter
  setConfigError: (message: string) => void;
  // info 提交中状态 setter
  setSubmitting: (value: boolean) => void;
  // info 关闭回调（提交成功后调用）
  onClose: () => void;
}

// info 提交逻辑 hook：返回提交处理函数
export function useConfigEditSubmit(
  params: UseConfigEditSubmitParams,
): () => Promise<void> {
  const {
    isClaudeTool,
    claudeModelMode,
    config,
    rawConfig,
    selectedModelId,
    models,
    supportsImage,
    maxContext,
    parameters,
    onSubmit,
    setConfigError,
    setSubmitting,
    onClose,
  } = params;
  // info i18n 翻译函数
  const { t } = useI18n();

  // info 提交表单：common 模式需主模型并剥离角色模型键；detailed 模式需至少一个角色模型且不写主模型
  const handleSubmit = useCallback(async () => {
    // info 是否 detailed（角色模型）模式
    const isDetailed = isClaudeTool && claudeModelMode === 'detailed';
    if (isDetailed) {
      if (!hasClaudeDetailedModels(config)) {
        setConfigError(t('settings.codeCli.dialog.roleModelsRequired'));
        return;
      }
    } else if (!selectedModelId) {
      setConfigError(t('settings.codeCli.dialog.selectModelFirst'));
      return;
    }
    // info 解析 raw 文本
    const parsed = parseRawConfig(rawConfig);
    if (!parsed) {
      setConfigError(t('settings.codeCli.dialog.invalidJson'));
      return;
    }
    // info 启动参数去空白后过白名单，不安全直接拦截（主进程启动器同源校验兜底）
    const trimmedParameters = parameters.trim();
    if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
      setConfigError(t('settings.codeCli.dialog.launch.parametersUnsafe'));
      return;
    }
    setSubmitting(true);
    try {
      // info common 模式提交剥离角色模型 env 键，保持配置文件主模型语义
      const nextConfig = isDetailed ? parsed : stripClaudeDetailedModels(parsed);
      // info 选中模型的元数据（模型目录透传，供后端写入 modelLabel/contextWindow/reasoning）
      const modelMeta = isDetailed
        ? undefined
        : models.find((model) => model.id === selectedModelId);
      await onSubmit({
        modelId: isDetailed ? null : selectedModelId,
        config: nextConfig,
        // info detailed 模式显式传 noPrimaryModel，后端跳过主模型回退/校验（角色模型写 env）
        noPrimaryModel: isDetailed || undefined,
        ...(modelMeta
          ? {
              modelMeta: {
                modelLabel: modelMeta.name,
                // info 1M 开关开启时取目录窗口与 1M 的较大者，关闭时保留目录原值
                contextWindow: maxContext
                  ? Math.max(modelMeta.contextWindow ?? 0, CLI_MAX_CONTEXT_TOKENS)
                  : modelMeta.contextWindow,
                supportsReasoning: modelMeta.supportsReasoning,
                // info 多模态以开关值为准（目录值仅作初值兜底）
                supportsImage,
              },
            }
          : {}),
        // info 模型能力三字段随 partial 落 providerConfig
        supportsImage,
        maxContext,
        parameters: trimmedParameters,
      });
      onClose();
    } catch {
      setConfigError(t('settings.codeCli.dialog.saveFailedRetry'));
    } finally {
      setSubmitting(false);
    }
  }, [
    isClaudeTool,
    claudeModelMode,
    config,
    rawConfig,
    selectedModelId,
    models,
    supportsImage,
    maxContext,
    parameters,
    onSubmit,
    setConfigError,
    setSubmitting,
    onClose,
    t,
  ]);

  return handleSubmit;
}
