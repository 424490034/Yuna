import type {
  ImageProviderKey,
  MusicProviderKey,
  VideoProviderKey,
} from '../types';

export type AIMediaKind = 'image' | 'video' | 'music';

export type FluxModelConfig = {
  width: number;
  height: number;
  steps: number;
  prompt_upsampling: boolean;
  seed: number;
  safety_tolerance: number;
  interval: number;
  output_format: 'jpeg' | 'png';
  guidance_scale: number;
};

export type KlingCameraControlConfig = {
  horizontal?: number;
  vertical?: number;
  pan?: number;
  tilt?: number;
  roll?: number;
  zoom?: number;
};

export type KlingModelConfig = {
  negative_prompt: string;
  cfg_scale: number;
  mode: 'std' | 'pro';
  camera_control?: {
    type?: string;
    config?: KlingCameraControlConfig;
  };
  aspect_ratio: '16:9' | '9:16' | '1:1';
  duration: '5' | '10';
  callback_url?: string;
};

export type VeoModelConfig = {
  seconds: '8';
  size: '1280x720' | '720x1280';
  watermark: boolean;
};

export type SoraModelConfig = {
  seconds: '4' | '8' | '10' | '12' | '15' | '25';
  size: '1280x720' | '720x1280' | '1024x1792' | '1792x1024';
};

export type SeedanceModelConfig = {
  seconds: number;
  size:
    | '16:9'
    | '9:16'
    | '4:3'
    | '3:4'
    | '1:1'
    | '21:9'
    | 'keep_ratio'
    | 'adaptive';
};

export type AIMediaModelConfigValue =
  | {
      version: 1;
      kind: 'image';
      provider: 'flux';
      modelId: string;
      config: FluxModelConfig;
    }
  | {
      version: 1;
      kind: 'video';
      provider: 'kling';
      modelId: string;
      config: KlingModelConfig;
    }
  | {
      version: 1;
      kind: 'video';
      provider: 'veo';
      modelId: string;
      config: VeoModelConfig;
    }
  | {
      version: 1;
      kind: 'video';
      provider: 'sora';
      modelId: string;
      config: SoraModelConfig;
    }
  | {
      version: 1;
      kind: 'video';
      provider: 'seedance';
      modelId: string;
      config: SeedanceModelConfig;
    };

export const normalizeModelId = (modelId?: string) => {
  return modelId && modelId.trim() ? modelId.trim() : 'default';
};

export const buildAIMediaModelConfigStorageKey = (params: {
  kind: AIMediaKind;
  provider: ImageProviderKey | VideoProviderKey | MusicProviderKey;
  modelId?: string;
}) => {
  const model = normalizeModelId(params.modelId);
  return `ai_media_model_config:${params.kind}:${params.provider}:${model}`;
};

export const getAIMediaModelConfigDocDefaults = (
  kind: AIMediaKind,
  provider: ImageProviderKey | VideoProviderKey | MusicProviderKey,
) => {
  if (kind === 'image' && provider === 'flux') {
    const value: FluxModelConfig = {
      width: 1024,
      height: 768,
      steps: 40,
      prompt_upsampling: false,
      seed: 42,
      safety_tolerance: 2,
      interval: 2,
      output_format: 'jpeg',
      guidance_scale: 3.5,
    };
    return value;
  }

  if (kind === 'video' && provider === 'kling') {
    const value: KlingModelConfig = {
      negative_prompt: '',
      cfg_scale: 0.87,
      mode: 'std',
      camera_control: {
        type: 'simple',
        config: {
          horizontal: -2,
          vertical: 1,
          pan: 4,
          tilt: 1,
          roll: 1,
          zoom: 6,
        },
      },
      aspect_ratio: '9:16',
      duration: '5',
      callback_url: '',
    };
    return value;
  }

  if (kind === 'video' && provider === 'veo') {
    const value: VeoModelConfig = {
      seconds: '8',
      size: '1280x720',
      watermark: false,
    };
    return value;
  }

  if (kind === 'video' && provider === 'sora') {
    const value: SoraModelConfig = {
      seconds: '15',
      size: '1280x720',
    };
    return value;
  }

  if (kind === 'video' && provider === 'seedance') {
    const value: SeedanceModelConfig = {
      seconds: 10,
      size: '1:1',
    };
    return value;
  }

  return undefined;
};

export const isMatchingAIMediaModelConfigValue = (
  value: unknown,
  params: { kind: AIMediaKind; provider: string; modelId: string },
): value is AIMediaModelConfigValue => {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    record.version === 1 &&
    record.kind === params.kind &&
    record.provider === params.provider &&
    record.modelId === params.modelId &&
    typeof record.config === 'object' &&
    record.config !== null
  );
};

export const supportsAIMediaModelConfig = (
  kind: AIMediaKind,
  provider: ImageProviderKey | VideoProviderKey | MusicProviderKey,
) => {
  if (kind === 'image') return provider === 'flux';
  if (kind === 'video')
    return (
      provider === 'kling' ||
      provider === 'veo' ||
      provider === 'sora' ||
      provider === 'seedance'
    );
  return false;
};
