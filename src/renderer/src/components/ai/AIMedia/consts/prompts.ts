import type {
  ImageProviderKey,
  MusicProviderKey,
  VideoProviderKey,
} from '../types';

export type AIMediaPromptItem = {
  key: string;
  title: string;
  description: string;
};

export const IMAGE_PROVIDER_LABEL: Record<ImageProviderKey, string> = {
  openai: 'OpenAI',
  flux: 'Flux',
  seedream: '即梦',
};

export const VIDEO_PROVIDER_LABEL: Record<VideoProviderKey, string> = {
  sora: 'Sora',
  kling: '可灵',
  veo: 'Veo',
  seedance: '即梦视频',
};

export const MUSIC_PROVIDER_LABEL: Record<MusicProviderKey, string> = {
  suno: 'Suno',
};

export const IMAGE_PROVIDER_MODELS: Record<ImageProviderKey, string[]> = {
  openai: ['gpt-4o-image-vip'],
  flux: [
    'bfl-flux-2-pro',
    'bfl-flux-2-max',
    'bfl-flux-2-flex',
    'flux-kontext-pro',
    'flux-kontext-max',
  ],
  seedream: ['doubao-seedream-4-0-250828'],
};

export const VIDEO_PROVIDER_MODELS: Record<VideoProviderKey, string[]> = {
  sora: ['sora-2', 'sora-2-pro'],
  kling: ['kling-v1', 'kling-v1-5', 'kling-v1-6'],
  veo: [
    'veo3.1-4k',
    'veo3.1-components-4k',
    'veo3.1-pro-4k',
    'veo3.1-pro',
    'veo3.1',
    'veo3.1-components',
    'veo3-pro',
    'veo3',
  ],
  seedance: [
    'doubao-seedance-1-5-pro_1080p',
    'doubao-seedance-1-5-pro_720p',
    'doubao-seedance-1-5-pro_480p',
    'doubao-seedance-1-0-pro_1080p',
    'doubao-seedance-1-0-pro_720p',
    'doubao-seedance-1-0-pro_480p',
    'doubao-seedance-1-0-pro-fast_1080p',
    'doubao-seedance-1-0-pro-fast_720p',
    'doubao-seedance-1-0-pro-fast_480p',
    'doubao-seedance-1-0-lite_1080p',
    'doubao-seedance-1-0-lite_720p',
    'doubao-seedance-1-0-lite_480p',
  ],
};

export const MUSIC_PROVIDER_MODELS: Record<MusicProviderKey, string[]> = {
  suno: ['chirp-v4', 'chirp-v3-0', 'chirp-v3-5'],
};

export const IMAGE_PROMPTS: AIMediaPromptItem[] = [
  {
    key: 'img-1',
    title: '产品海报',
    description:
      '生成一张产品海报：极简白底，居中摆放产品，柔光棚拍，中文标题“新品上市”，4K，细节清晰。',
  },
  {
    key: 'img-2',
    title: '头像写实',
    description:
      '生成一张写实头像：自然光，浅景深，肤色真实，发丝清晰，背景虚化，1:1。',
  },
  {
    key: 'img-3',
    title: '壁纸插画',
    description:
      '生成一张桌面壁纸插画：赛博城市夜景，霓虹灯，雨后反光，电影感，16:9。',
  },
];

export const VIDEO_PROMPTS: AIMediaPromptItem[] = [
  {
    key: 'vid-1',
    title: '镜头运动',
    description:
      '生成一段视频：航拍镜头缓慢推进，云海翻涌，日出金光穿透云层，电影级色彩，16:9。',
  },
  {
    key: 'vid-2',
    title: '产品展示',
    description:
      '生成一段视频：产品在旋转台上缓慢旋转，柔光棚拍，背景纯色，细节锐利，16:9。',
  },
  {
    key: 'vid-3',
    title: '角色动作',
    description:
      '生成一段视频：街头行走的年轻人，手持咖啡，微风吹动衣角，手持摄影感，9:16。',
  },
];

export const MUSIC_PROMPTS: AIMediaPromptItem[] = [
  {
    key: 'msc-1',
    title: '流行副歌',
    description:
      '生成一首中文流行歌：明亮节奏，抓耳副歌，主题“冬日告白”，带一点复古合成器，约30秒。',
  },
  {
    key: 'msc-2',
    title: '纯音乐氛围',
    description:
      '生成一段纯音乐：Lo-fi 氛围，轻鼓点，电钢琴与环境噪声，适合学习与放松，约45秒。',
  },
  {
    key: 'msc-3',
    title: '史诗配乐',
    description:
      '生成一段史诗配乐：管弦乐，渐强铺陈，英雄主题，电影预告片风格，约40秒。',
  },
];
