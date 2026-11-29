/**
 * petBalanceFixtures — 余额播报测试共用替身与样例数据。
 *
 * 提供窗口 pet 事件通道替身、用量报表样例、服务商价目样例与 hook 入参构造。
 */
import { makeTestPetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type {
  PetModelPrice,
  PetSettings,
} from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type { UsePetBalanceOptions } from '../../usePetBalance';
import type { UsageReportPayload } from '../../useIdeWorkEvents';

/** 窗口 pet 事件通道替身（jsdom 无 preload 实现） */
type PetBridge = {
  pet?: {
    onEvent: (func: (payload: unknown) => void) => () => void;
  };
};

/** 当前订阅回调（安装替身后由 hook 写入） */
export let petEventHandler: ((payload: unknown) => void) | null = null;

/** 重置订阅回调（每个用例开始前调用） */
export const resetPetEventHandler = (): void => {
  petEventHandler = null;
};

/** 安装窗口 pet 事件通道替身 */
export const installPetBridge = (): void => {
  const target = window as unknown as { electron?: PetBridge };
  target.electron = {
    pet: {
      onEvent: (func) => {
        petEventHandler = func;
        return () => {
          petEventHandler = null;
        };
      },
    },
  };
};

/** 单个日桶（仅填余额口径所需字段） */
const makeDay = (dayKey: string, total: number) => ({
  currency: 'USD' as const,
  dayKey,
  input: total,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  total,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  turnCount: 1,
});

/** 一份用量报表（日均 1.5、今日 1.5 → 50%） */
export const makeReport = (): UsageReportPayload => ({
  type: 'usage-report',
  currency: 'USD',
  hours: [],
  days: [makeDay('2026-11-28', 1), makeDay('2026-11-29', 2)],
  recent24h: { total: 1.5, tokens: 0, turns: 1, currency: 'USD' },
  today: { total: 1.5, tokens: 0, turns: 1, currency: 'USD' },
  cacheHitRate: null,
});

/** 服务商价目样例（登记 antigravity-1） */
export const makePricing = (): PetModelPrice[] => [
  {
    currency: 'USD',
    providerId: 'antigravity-1',
    providerLabel: 'Antigravity',
    modelId: 'gemini-3-pro',
    crossProvider: false,
    markupMode: 'none',
    markupValue: 0,
    input: 1,
    output: 1,
    cacheRead: 0,
    cacheWrite: 0,
  },
];

/** 构造 hook 入参 */
export const makeOptions = (
  overrides: Partial<UsePetBalanceOptions> = {},
): UsePetBalanceOptions => {
  const settings = overrides.settings ?? makeTestPetSettings();
  return {
    petId: 'main',
    settings,
    settingsRef: { current: settings },
    playSpecial: jest.fn(),
    say: jest.fn(),
    ...overrides,
  };
};

/** 关闭余额展示的实例设置 */
export const makeBalanceOffSettings = (): PetSettings =>
  makeTestPetSettings({
    pets: [
      {
        id: 'main',
        name: '宠物',
        packRoot: 'main',
        size: 260,
        balanceEnabled: false,
        whisperEnabled: true,
        workStatusEnabled: true,
        fixedEnabled: true,
        display: 'both',
        position: { corner: 'top-right', marginX: 24, marginY: 100 },
      },
    ],
  });

/** 取第一条气泡文案 */
export const firstBubble = (options: UsePetBalanceOptions): string =>
  (options.say as jest.Mock).mock.calls[0][1] as string;
