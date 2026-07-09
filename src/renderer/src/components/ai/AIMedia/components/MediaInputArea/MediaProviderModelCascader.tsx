import React, { useCallback, useEffect, useMemo } from 'react';
import { Cascader } from 'antd';
import type { CascaderProps } from 'antd';
import type { DefaultOptionType } from 'antd/es/cascader';
import type {
  ImageProviderKey,
  MusicProviderKey,
  VideoProviderKey,
} from '../../types';
import {
  IMAGE_PROVIDER_LABEL,
  IMAGE_PROVIDER_MODELS,
  MUSIC_PROVIDER_LABEL,
  MUSIC_PROVIDER_MODELS,
  VIDEO_PROVIDER_LABEL,
  VIDEO_PROVIDER_MODELS,
} from '../../consts/prompts';
import { useAIMediaModelContext } from '../../providers/aiModel';

type ModelProvider = ImageProviderKey | VideoProviderKey | MusicProviderKey;
type AIMediaKind = 'image' | 'video' | 'music';

type ImageProps = {
  kind: 'image';
  provider: ImageProviderKey;
  onProviderChange: (value: ImageProviderKey) => void;
  disabled: boolean;
};

type VideoProps = {
  kind: 'video';
  provider: VideoProviderKey;
  onProviderChange: (value: VideoProviderKey) => void;
  disabled: boolean;
};

type MusicProps = {
  kind: 'music';
  provider: MusicProviderKey;
  onProviderChange: (value: MusicProviderKey) => void;
  disabled: boolean;
};

type MediaProviderModelCascaderProps = ImageProps | VideoProps | MusicProps;

type CascaderOnChange = NonNullable<
  CascaderProps<DefaultOptionType>['onChange']
>;
type CascaderOnChangeValue = Parameters<CascaderOnChange>[0];

const modelLabelByKind = (kind: AIMediaKind) => {
  if (kind === 'image') return IMAGE_PROVIDER_LABEL;
  if (kind === 'music') return MUSIC_PROVIDER_LABEL;
  return VIDEO_PROVIDER_LABEL;
};

const modelIdsByKindAndProvider = (
  kind: AIMediaKind,
  provider: ModelProvider,
) => {
  if (kind === 'image') {
    return IMAGE_PROVIDER_MODELS[provider as ImageProviderKey] ?? [];
  }
  if (kind === 'music') {
    const ids = MUSIC_PROVIDER_MODELS[provider as MusicProviderKey] ?? [];
    return ids.filter((id) => id.startsWith('chirp'));
  }
  return VIDEO_PROVIDER_MODELS[provider as VideoProviderKey] ?? [];
};

const defaultModelIdByKindAndProvider = (
  kind: AIMediaKind,
  provider: ModelProvider,
  controlModelId?: string,
) => {
  const ids = modelIdsByKindAndProvider(kind, provider);
  if (controlModelId && ids.includes(controlModelId)) return controlModelId;
  return ids[0];
};

export const MediaProviderModelCascader: React.FC<
  MediaProviderModelCascaderProps
> = (props) => {
  const { kind, provider, onProviderChange, disabled } = props;
  const { control, selectedModelId, setSelectedModelId } =
    useAIMediaModelContext();

  const resolvePathValues = useCallback(
    (values: CascaderOnChangeValue): Array<string | number> => {
      if (!Array.isArray(values) || values.length === 0) return [];
      const first = values[0];
      if (Array.isArray(first)) {
        const last = values[values.length - 1];
        return Array.isArray(last) ? last : [];
      }
      return values as Array<string | number>;
    },
    [],
  );

  const selectedModel = useMemo(() => {
    if (kind === 'image') return selectedModelId.image;
    if (kind === 'video') return selectedModelId.video;
    return selectedModelId.music;
  }, [
    kind,
    selectedModelId.image,
    selectedModelId.music,
    selectedModelId.video,
  ]);

  useEffect(() => {
    if (kind !== 'music') return;
    if (!selectedModel) return;
    if (selectedModel.startsWith('chirp')) return;

    const fallbackModelId = defaultModelIdByKindAndProvider(
      'music',
      provider as ModelProvider,
      control?.musicModelId,
    );
    if (!fallbackModelId) return;
    if (fallbackModelId === selectedModel) return;
    setSelectedModelId('music', fallbackModelId);
  }, [
    control?.musicModelId,
    kind,
    provider,
    selectedModel,
    setSelectedModelId,
  ]);

  const modelIdsForOption = useCallback(
    (optionProvider: ModelProvider) => {
      const ids = modelIdsByKindAndProvider(kind, optionProvider);
      if (
        optionProvider === provider &&
        selectedModel &&
        !ids.includes(selectedModel) &&
        (kind !== 'music' || selectedModel.startsWith('chirp'))
      ) {
        return [selectedModel, ...ids];
      }
      return ids;
    },
    [kind, provider, selectedModel],
  );

  const options = useMemo((): DefaultOptionType[] => {
    const labels = modelLabelByKind(kind);
    const keys = Object.keys(labels) as Array<keyof typeof labels>;
    return keys.map((k) => ({
      label: labels[k],
      value: String(k),
      children: modelIdsForOption(k as ModelProvider).map((id) => ({
        label: id,
        value: id,
      })),
    }));
  }, [kind, modelIdsForOption]);

  const value = useMemo(() => {
    return selectedModel ? [provider, selectedModel] : [provider];
  }, [provider, selectedModel]);

  const getPopupContainer = useCallback((trigger: HTMLElement) => {
    return (trigger.parentElement || document.body) as HTMLElement;
  }, []);

  const handleChange = useCallback(
    (values: CascaderOnChangeValue) => {
      const pathValues = resolvePathValues(values);
      const nextProvider = pathValues[0];
      const nextModel = pathValues[1];
      if (typeof nextProvider !== 'string' || nextProvider.length === 0) return;

      const controlDefaultModelId =
        kind === 'image'
          ? control?.imageModelId
          : kind === 'video'
            ? control?.videoModelId
            : control?.musicModelId;

      const fallbackModelId = defaultModelIdByKindAndProvider(
        kind,
        nextProvider as ModelProvider,
        controlDefaultModelId,
      );

      if (kind === 'image') {
        if (
          nextProvider === 'openai' ||
          nextProvider === 'flux' ||
          nextProvider === 'seedream'
        ) {
          onProviderChange(nextProvider);
        }
      } else if (kind === 'music') {
        if (nextProvider === 'suno') {
          onProviderChange(nextProvider);
        }
      } else if (
        nextProvider === 'sora' ||
        nextProvider === 'kling' ||
        nextProvider === 'veo' ||
        nextProvider === 'seedance'
      ) {
        onProviderChange(nextProvider);
      }

      if (typeof nextModel === 'string' && nextModel.length > 0) {
        setSelectedModelId(kind, nextModel);
        return;
      }

      if (!fallbackModelId) return;
      const providerModels = modelIdsByKindAndProvider(
        kind,
        nextProvider as ModelProvider,
      );
      if (selectedModel && providerModels.includes(selectedModel)) return;
      setSelectedModelId(kind, fallbackModelId);
    },
    [
      control?.imageModelId,
      control?.musicModelId,
      control?.videoModelId,
      kind,
      onProviderChange,
      resolvePathValues,
      selectedModel,
      setSelectedModelId,
    ],
  );

  return (
    <Cascader
      value={value}
      options={options}
      placeholder="模型配置 / 模型"
      disabled={disabled}
      allowClear={false}
      showSearch
      style={{ width: 130 }}
      changeOnSelect
      getPopupContainer={getPopupContainer}
      onChange={handleChange}
    />
  );
};
