import type {
  SpeedLimitAdaptive,
  SpeedLimitAuto,
  SpeedLimitSchedule,
  SpeedLimitSettings,
  SpeedLimitVideoApp,
  SpeedTestProvider,
  SpeedTestSettings,
} from './types';

/** 默认测速提供方 */
export const DEFAULT_SPEED_TEST_PROVIDERS: SpeedTestProvider[] = [
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    download: {
      url: 'https://speed.cloudflare.com/__down',
      sizeParam: 'bytes',
    },
    upload: { url: 'https://speed.cloudflare.com/__up' },
  },
  {
    id: 'apple',
    label: 'Apple',
    download: { url: 'https://mensura.cdn-apple.com/api/v1/gm/large' },
    upload: null,
  },
];

/** 默认日程 */
export const DEFAULT_SCHEDULE: SpeedLimitSchedule = {
  enabled: false,
  from: '23:00',
  to: '07:00',
  days: [],
};

/** 默认视频应用 */
export const DEFAULT_VIDEO_APP: SpeedLimitVideoApp = {
  enabled: false,
  processNames: [],
};

/** 默认测速配置 */
export const DEFAULT_SPEED_TEST: SpeedTestSettings = {
  providers: DEFAULT_SPEED_TEST_PROVIDERS,
  selectedProviderId: 'cloudflare',
  concurrency: 4,
  maxDurationSec: 10,
  maxDataMB: 1024,
};

/** 默认自适应配置 */
export const DEFAULT_ADAPTIVE: SpeedLimitAdaptive = {
  enabled: false,
  linkDown: 0,
  linkUp: 0,
  headroomPercent: 80,
  speedTest: DEFAULT_SPEED_TEST,
};

/** 默认自动配置 */
export const DEFAULT_AUTO: SpeedLimitAuto = {
  schedule: DEFAULT_SCHEDULE,
  videoApp: DEFAULT_VIDEO_APP,
  adaptive: DEFAULT_ADAPTIVE,
};

/** 默认限速设置 */
export const DEFAULT_SPEED_LIMIT_SETTINGS: SpeedLimitSettings = {
  base: { download: 0, upload: 0 },
  alt: { download: 512 * 1024, upload: 64 * 1024 },
  turtle: 'off',
  auto: DEFAULT_AUTO,
};
