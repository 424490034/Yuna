export type AIMediaRouteKey = 'image' | 'video' | 'music';

export type AIMediaRole = 'user' | 'assistant';

export type AIMediaAssistantContent =
  | { type: 'text'; text: string }
  | { type: 'task'; taskId: string };

export type ImageProviderKey = 'openai' | 'flux' | 'seedream';

export type VideoProviderKey =
  | 'sora'
  | 'kling'
  | 'veo'
  | 'seedance';

export type MusicProviderKey = 'suno';

export type AIMediaKind = 'image' | 'video' | 'music';

export type AIMediaTaskStatus = 'running' | 'success' | 'error';

export type AIMediaMessage =
  | {
      key: string;
      role: 'user';
      content: string;
      createTime: number;
    }
  | {
      key: string;
      role: 'assistant';
      content: AIMediaAssistantContent;
      createTime: number;
    };

export type AIMediaTaskBase = {
  id: string;
  kind: AIMediaKind;
  provider: ImageProviderKey | VideoProviderKey | MusicProviderKey;
  prompt: string;
  request: unknown;
  createResponse: unknown;
  lastTaskResponse?: unknown;
  status: AIMediaTaskStatus;
  errorMessage?: string;
  createTime: number;
};

export type AIMediaImageTask = AIMediaTaskBase & {
  kind: 'image';
  provider: ImageProviderKey;
  images: string[];
};

export type AIMediaVideoTask = AIMediaTaskBase & {
  kind: 'video';
  provider: VideoProviderKey;
  videoUrl?: string;
};

export type AIMediaMusicTask = AIMediaTaskBase & {
  kind: 'music';
  provider: MusicProviderKey;
  audios: string[];
};

export type AIMediaTask =
  | AIMediaImageTask
  | AIMediaVideoTask
  | AIMediaMusicTask;
