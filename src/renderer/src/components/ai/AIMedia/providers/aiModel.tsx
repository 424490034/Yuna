import React, {
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { AIControl, AiModelsResponse } from '../../../../apis/ai/control';
import { useAIModel } from '../hooks/useAiModel';

type AIMediaKind = 'image' | 'video' | 'music';

type AIMediaModelState = {
  control?: AIControl;
  models?: AiModelsResponse;
  loading: boolean;
  selectedModelId: {
    image?: string;
    video?: string;
    music?: string;
  };
};

type AIMediaModelActions = {
  refresh: () => Promise<void>;
  setSelectedModelId: (kind: AIMediaKind, modelId: string) => void;
};

type AIMediaModelContextValue = AIMediaModelState & AIMediaModelActions;

const InitialContext: AIMediaModelContextValue = {
  control: undefined,
  models: undefined,
  loading: false,
  selectedModelId: {},
  refresh: async () => undefined,
  setSelectedModelId: () => undefined,
};

const AIMediaModelContext =
  React.createContext<AIMediaModelContextValue>(InitialContext);

type AIMediaModelProviderProps = {
  children: ReactNode;
};

const getDefaultModelId = (
  control: AIControl | undefined,
  kind: AIMediaKind,
) => {
  if (!control) return undefined;
  if (kind === 'image') return control.imageModelId || undefined;
  if (kind === 'video') return control.videoModelId || undefined;
  return control.musicModelId || undefined;
};

export const AIMediaModelProvider: React.FC<AIMediaModelProviderProps> = ({
  children,
}) => {
  const [{ control, loading, models }, { onFetchControl }] = useAIModel();

  const [selectedModelId, setSelectedModelIdState] = useState<{
    image?: string;
    video?: string;
    music?: string;
  }>({});

  const setSelectedModelId = useCallback(
    (kind: AIMediaKind, modelId: string) => {
      setSelectedModelIdState((prev) => ({ ...prev, [kind]: modelId }));
    },
    [],
  );

  const refresh = useCallback(async () => {
    await onFetchControl();
  }, [onFetchControl]);

  useEffect(() => {
    if (!control) return;

    setSelectedModelIdState((prev) => {
      const next = { ...prev };

      const imageDefault = getDefaultModelId(control, 'image');
      if (!next.image && imageDefault) next.image = imageDefault;

      const videoDefault = getDefaultModelId(control, 'video');
      if (!next.video && videoDefault) next.video = videoDefault;

      const musicDefault = getDefaultModelId(control, 'music');
      if (!next.music && musicDefault) next.music = musicDefault;

      return next;
    });
  }, [control]);

  const value = useMemo<AIMediaModelContextValue>(
    () => ({
      control,
      models,
      loading,
      selectedModelId,
      refresh,
      setSelectedModelId,
    }),
    [control, loading, models, refresh, selectedModelId, setSelectedModelId],
  );

  return (
    <AIMediaModelContext.Provider value={value}>
      {children}
    </AIMediaModelContext.Provider>
  );
};

export const useAIMediaModelContext = () => useContext(AIMediaModelContext);

const firstDigitIndex = (segments: string[]) => {
  return segments.findIndex((s) => /\d/.test(s));
};

export const resolveModelGroupKey = (modelId: string) => {
  if (!modelId) return '';
  if (modelId.includes('/')) return modelId.split('/')[0] || modelId;
  if (modelId.includes(':')) return modelId.split(':')[0] || modelId;

  const parts = modelId.split('-').filter(Boolean);
  if (parts.length <= 1) return modelId;

  const digitAt = firstDigitIndex(parts);
  if (digitAt <= 0) return `${parts[0]}-${parts[1]}`;

  const take = Math.min(digitAt + 1, parts.length);
  return parts.slice(0, take).join('-');
};

export const resolveModelLeafLabel = (modelId: string, groupKey: string) => {
  if (!modelId) return '默认';
  if (!groupKey || groupKey === modelId) return '默认';

  if (modelId.startsWith(`${groupKey}/`)) {
    const rest = modelId.slice(groupKey.length + 1);
    return rest || '默认';
  }

  if (modelId.startsWith(`${groupKey}:`)) {
    const rest = modelId.slice(groupKey.length + 1);
    return rest || '默认';
  }

  if (modelId.startsWith(`${groupKey}-`)) {
    const rest = modelId.slice(groupKey.length + 1);
    return rest || '默认';
  }

  return modelId;
};
