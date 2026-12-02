/**
 * usePetBalance.test — 余额播报链路（事件监听 / 用量口径 / 服务商额度 / 跳过规则）。
 *
 * 覆盖：右键事件定向播报六档动画与气泡、服务商额度优先、未登记/未查到的说明气泡、
 * 睡觉中与实例关闭时跳过、非本实例事件忽略、卸载后清理监听。
 */
/** 用量报表请求替身（用例注入：推一份报表并正常 resolve） */
let mockUsageFetchImpl: () => Promise<unknown> = async () => undefined;
/** 设置 RPC 替身（服务商额度来源） */
let mockPostSettingsRpc: (body: Record<string, unknown>) => Promise<unknown> = async () => null;

jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetDesktopUsageReport: () => [{}, () => mockUsageFetchImpl()],
}));

jest.mock('../../../../../ai/yunaPanel/modelBridgeRpc', () => ({
  postSettingsRpc: (body: Record<string, unknown>) => mockPostSettingsRpc(body),
}));

import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import { makeTestPetSettings } from '../../../../../../../../main/utils/petDesktop/petSettings';
import type {
  PetModelPrice,
  PetSettings,
} from '../../../../../../../../main/utils/petDesktop/petSettings';
import { PET_BALANCE_REFRESH_EVENT } from '../../petMenuModel';
import { DEFAULT_ANIMATIONS } from '../../consts/animationConfig';
import { usePetBalance, type UsePetBalanceOptions } from '../usePetBalance';
import type { UsageReportPayload } from '../useIdeWorkEvents';

/** 窗口 pet 事件通道替身（jsdom 无 preload 实现） */
type PetBridge = {
  pet?: {
    onEvent: (func: (payload: unknown) => void) => () => void;
  };
};

/** 事件订阅回调（安装替身后由 hook 写入） */
let petEventHandler: ((payload: unknown) => void) | null = null;

/** 安装窗口 pet 事件通道替身 */
const installPetBridge = (): void => {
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
const makeReport = (): UsageReportPayload => ({
  type: 'usage-report',
  currency: 'USD',
  hours: [],
  days: [makeDay('2026-11-28', 1), makeDay('2026-11-29', 2)],
  recent24h: { total: 1.5, tokens: 0, turns: 1, currency: 'USD' },
  today: { total: 1.5, tokens: 0, turns: 1, currency: 'USD' },
  cacheHitRate: null,
});

/** 服务商价目样例 */
const makePricing = (): PetModelPrice[] => [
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
const makeOptions = (overrides: Partial<UsePetBalanceOptions> = {}): UsePetBalanceOptions => {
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
const makeBalanceOffSettings = (): PetSettings =>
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

/** 派发余额刷新事件（等待异步链路结算） */
const dispatchRefresh = async (petId?: string): Promise<void> => {
  await act(async () => {
    window.dispatchEvent(
      new CustomEvent(PET_BALANCE_REFRESH_EVENT, { detail: petId ? { petId } : undefined }),
    );
    await Promise.resolve();
    await Promise.resolve();
  });
};

/** 取第一条气泡文案 */
const firstBubble = (options: UsePetBalanceOptions): string =>
  (options.say as jest.Mock).mock.calls[0][1] as string;

describe('usePetBalance 余额播报', () => {
  beforeEach(() => {
    petEventHandler = null;
    installPetBridge();
    mockUsageFetchImpl = async () => {
      // info 报表请求完成前主进程推送 usage-report（此处同步模拟推送时序）
      petEventHandler?.(makeReport());
      return undefined;
    };
    mockPostSettingsRpc = async () => null;
  });

  it('未登记服务商时按本地用量播报，并附说明气泡', async () => {
    const options = makeOptions();
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('main');

    expect(options.playSpecial).toHaveBeenCalledTimes(1);
    // info 余额素材已扩充为六档，断言命中的素材来自余额池而非固定名
    expect(DEFAULT_ANIMATIONS.events.balance).toContain(
      (options.playSpecial as jest.Mock).mock.calls[0][0] as string,
    );
    expect(firstBubble(options)).toContain('已用 $1.50 / 预算 $3.00');
    expect(firstBubble(options)).toContain('还没登记服务商额度');
  });

  it('登记服务商且查到额度时优先播报额度（剩余/最低阈值）', async () => {
    mockPostSettingsRpc = async () => ({
      ok: true,
      settings: {
        models: {
          providers: [
            {
              id: 'antigravity-1',
              displayName: 'Antigravity',
              oauthAuth: {
                provider: 'antigravity',
                usage: { known: true, creditAmount: 100, minCreditAmount: 10 },
              },
            },
          ],
        },
      },
    });
    const options = makeOptions({
      settings: makeTestPetSettings({ pricing: makePricing() }),
    });
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('main');

    expect(firstBubble(options)).toContain('Antigravity：剩余 100 / 最低可用 10');
  });

  it('登记服务商但没查到额度时回落本地用量并提示', async () => {
    mockPostSettingsRpc = async () => ({ ok: true, settings: {} });
    const options = makeOptions({
      settings: makeTestPetSettings({ pricing: makePricing() }),
    });
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('main');

    expect(firstBubble(options)).toContain('已用 $1.50');
    expect(firstBubble(options)).toContain('这次没查到服务商额度');
  });

  it('睡觉中跳过播报（不请求报表）', async () => {
    const fetchSpy = jest.fn(async () => undefined);
    mockUsageFetchImpl = fetchSpy;
    const phaseRef: MutableRefObject<string> = { current: 'sleep-loop' };
    const options = makeOptions({ phaseRef });
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('main');

    expect(options.playSpecial).not.toHaveBeenCalled();
    expect(options.say).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('锁占用时跳过播报', async () => {
    const options = makeOptions({ isLocked: () => true });
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('main');

    expect(options.playSpecial).not.toHaveBeenCalled();
  });

  it('实例关闭余额展示时跳过播报', async () => {
    const settings = makeBalanceOffSettings();
    const options = makeOptions({ settings, settingsRef: { current: settings } });
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('main');

    expect(options.playSpecial).not.toHaveBeenCalled();
  });

  it('定向到其他实例的事件不响应', async () => {
    const options = makeOptions();
    renderHook(() => usePetBalance(options));

    await dispatchRefresh('other-pet');

    expect(options.playSpecial).not.toHaveBeenCalled();
  });

  it('卸载后不再响应余额事件', async () => {
    const options = makeOptions();
    const { unmount } = renderHook(() => usePetBalance(options));

    unmount();
    await dispatchRefresh('main');

    expect(options.playSpecial).not.toHaveBeenCalled();
  });

  it('报表为空时给出未查到提示', async () => {
    mockUsageFetchImpl = async () => undefined;
    const options = makeOptions();
    jest.useFakeTimers();
    renderHook(() => usePetBalance(options));

    // 先派发事件让请求链启动，再推进等待上限触发兜底
    act(() => {
      window.dispatchEvent(
        new CustomEvent(PET_BALANCE_REFRESH_EVENT, { detail: { petId: 'main' } }),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(1300);
      await Promise.resolve();
    });
    jest.useRealTimers();

    expect(firstBubble(options)).toContain('这次没查到余额数据');
  });
});
