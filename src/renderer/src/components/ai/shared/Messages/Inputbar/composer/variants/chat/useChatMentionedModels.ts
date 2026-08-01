// info 聊天模型提及 Hook
// info 管理聊天 Composer 中的多模型选择器状态
// info 基于 Cherry Studio useChatMentionedModels.ts 设计迁移

import { useCallback, useEffect, useRef, useState } from 'react';

// info 模型接口
interface Model {
  // info 模型 ID
  id: string;
  // info 模型名称
  name: string;
}

// info 模型选择器参数
interface UseMentionedModelSelectorParams {
  // info 是否启用模型选择器 UI
  enabled: boolean | undefined;
  // info 运行时模型
  runtimeModel: Model | undefined;
  // info 运行时模型是否加载中
  runtimeModelPending: boolean;
  // info 选中的助手 ID
  selectedAssistantId: string | null;
  // info 话题 ID
  topicId: string;
  // info 已提及的模型列表
  mentionedModels: Model[];
  // info 设置已提及的模型列表
  setMentionedModels: (models: Model[]) => void;
  // info 运行时变更时是否保留显式选择
  preserveExplicitSelectionOnRuntimeChange?: boolean;
  // info 应用单个模型到助手
  onModelSelect: (model: Model | undefined) => void;
}

// info 模型选择器返回值
interface UseMentionedModelSelectorResult {
  // info 模型选择器当前值
  mentionedModelSelectorValue: Model[];
  // info 多选模式是否启用
  mentionedModelMultiSelectMode: boolean;
  // info 处理模型选择
  handleMentionedModelsSelect: (models: Model[]) => void;
  // info 处理多选模式切换
  handleMentionedModelMultiSelectModeChange: (enabled: boolean) => void;
  // info 恢复模型选择器到默认状态
  handleMentionedModelSelectorRestore: () => void;
}

// info 聊天模型提及 Hook
// info 管理模型多选选择器的值、多选开关和（重新）初始化
// info 同步到活跃的话题/助手/模型
export function useChatMentionedModels({
  enabled,
  runtimeModel,
  runtimeModelPending,
  selectedAssistantId,
  topicId,
  mentionedModels,
  setMentionedModels,
  preserveExplicitSelectionOnRuntimeChange,
  onModelSelect,
}: UseMentionedModelSelectorParams): UseMentionedModelSelectorResult {
  // info 多选模式状态
  const [mentionedModelMultiSelectMode, setMentionedModelMultiSelectMode] = useState(false);
  // info 模型选择器值
  const [mentionedModelSelectorValue, setMentionedModelSelectorValue] = useState<Model[]>([]);
  // info 初始化 Key 引用
  const mentionedModelSelectorInitKeyRef = useRef<string | null>(null);
  // info 选择器范围 Key 引用
  const selectorScopeKeyRef = useRef<string | null>(null);
  // info 多选模式引用（避免闭包过期）
  const mentionedModelMultiSelectModeRef = useRef(mentionedModelMultiSelectMode);
  // info 选择器值引用（避免闭包过期）
  const mentionedModelSelectorValueRef = useRef(mentionedModelSelectorValue);
  // info 已提及模型引用（避免闭包过期）
  const mentionedModelsRef = useRef(mentionedModels);

  mentionedModelMultiSelectModeRef.current = mentionedModelMultiSelectMode;
  mentionedModelSelectorValueRef.current = mentionedModelSelectorValue;
  mentionedModelsRef.current = mentionedModels;

  // info 初始化模型选择器
  // info 使用 ref 模式避免 useEffectEvent 依赖
  const initializeRef = useRef<(isInitialSelection: boolean, preserveExplicitSelection: boolean, selectedModel?: Model) => void>(() => undefined);
  initializeRef.current = (isInitialSelection: boolean, preserveExplicitSelection: boolean, selectedModel?: Model) => {
    const currentMentionedModels = mentionedModelsRef.current;
    const keepCurrentSelection = preserveExplicitSelection && currentMentionedModels.length > 0;
    setMentionedModelSelectorValue(
      keepCurrentSelection || (isInitialSelection && currentMentionedModels.length > 1)
        ? currentMentionedModels
        : selectedModel
          ? [selectedModel]
          : [],
    );
    setMentionedModelMultiSelectMode(false);

    if (!isInitialSelection && currentMentionedModels.length > 0 && !keepCurrentSelection) {
      setMentionedModels([]);
    }
  };

  useEffect(() => {
    if (!enabled) {
      mentionedModelSelectorInitKeyRef.current = null;
      selectorScopeKeyRef.current = null;
      setMentionedModelSelectorValue((currentModels) => (currentModels.length === 0 ? currentModels : []));
      setMentionedModelMultiSelectMode((currentEnabled) => (currentEnabled ? false : currentEnabled));
      return;
    }

    if (!runtimeModel && runtimeModelPending) {
      return;
    }

    const selectorScopeKey = `${topicId}:${selectedAssistantId ?? 'no-assistant'}`;
    const initializationKey = `${selectorScopeKey}:${runtimeModel?.id ?? 'no-model'}`;
    if (mentionedModelSelectorInitKeyRef.current === initializationKey) return;

    const isInitialSelection = mentionedModelSelectorInitKeyRef.current === null;
    const isSameSelectorScope = selectorScopeKeyRef.current === selectorScopeKey;
    mentionedModelSelectorInitKeyRef.current = initializationKey;
    selectorScopeKeyRef.current = selectorScopeKey;
    initializeRef.current(
      isInitialSelection,
      Boolean(preserveExplicitSelectionOnRuntimeChange && isSameSelectorScope),
      runtimeModel,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 此 effect 由 topic/assistant/model 键控
  }, [
    runtimeModel,
    runtimeModelPending,
    selectedAssistantId,
    topicId,
    enabled,
    preserveExplicitSelectionOnRuntimeChange,
  ]);

  // info 处理模型选择
  const handleMentionedModelsSelect = useCallback(
    (nextModels: Model[]) => {
      setMentionedModelSelectorValue(nextModels);
      if (mentionedModelMultiSelectModeRef.current) {
        setMentionedModels(nextModels);
        return;
      }

      setMentionedModels(nextModels);
      const [nextModel] = nextModels;
      if (nextModel) onModelSelect(nextModel);
    },
    [onModelSelect, setMentionedModels],
  );

  // info 处理多选模式切换
  const handleMentionedModelMultiSelectModeChange = useCallback(
    (nextEnabled: boolean) => {
      mentionedModelMultiSelectModeRef.current = nextEnabled;
      setMentionedModelMultiSelectMode(nextEnabled);

      if (nextEnabled) {
        return;
      }

      const collapsedModels = mentionedModelSelectorValueRef.current.slice(0, 1);
      setMentionedModelSelectorValue(collapsedModels);
      setMentionedModels(collapsedModels);
    },
    [setMentionedModels],
  );

  // info 恢复模型选择器到默认状态
  const handleMentionedModelSelectorRestore = useCallback(() => {
    mentionedModelMultiSelectModeRef.current = false;
    setMentionedModelMultiSelectMode(false);
    setMentionedModelSelectorValue(runtimeModel ? [runtimeModel] : []);
    setMentionedModels([]);
  }, [runtimeModel, setMentionedModels]);

  return {
    mentionedModelSelectorValue,
    mentionedModelMultiSelectMode,
    handleMentionedModelsSelect,
    handleMentionedModelMultiSelectModeChange,
    handleMentionedModelSelectorRestore,
  };
}