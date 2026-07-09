import type { AIMediaRouteKey } from '../types';

export type AIMediaRouteItem = {
  key: AIMediaRouteKey;
  label: string;
};

export const AIMEDIA_ROUTES: AIMediaRouteItem[] = [
  { key: 'image', label: '图片' },
  { key: 'video', label: '视频' },
  { key: 'music', label: '音乐' },
];
