import { VideoTaskStatus } from './taskStatus';

export type ComposeMode = 'video' | 'audio';

export type SubtitleStyle = 'default' | 'bold' | 'shadow';
export type FontSizeMode = 'auto' | 'custom';

export type ComposeTask = {
  id: string;
  name: string;
  uuid?: string;
  videoPath: string;
  audioPath: string;
  subtitlePath?: string;
  exportPath: string;
  rename: string;
  mode: ComposeMode;
  audioStart?: number;
  audioEnd?: number;
  subtitleStyle: SubtitleStyle;
  fontSizeMode: FontSizeMode;
  customFontSize?: number;
  status: VideoTaskStatus;
  statusDict: string;
  createTime?: number;
  updateTime?: number;
};

export type ComposeTaskConfig = {
  autoCompose: boolean;
  composing: boolean;
  fontsDir?: string;
  createTime?: number;
  updateTime?: number;
};

export type ComposeProgressItem = {
  progress: number;
  status: VideoTaskStatus;
  createTime?: number;
  updateTime?: number;
};
