/**
 * @jest-environment node
 */
import {
  SpeedLimitService,
  applySpeedLimitPatch,
  normalizeSpeedLimitSettings,
  type SpeedLimitSettings,
} from '../core/speedLimit';

/** 创建可变更限速设置 */
const createState = (): { settings: SpeedLimitSettings } => ({
  settings: normalizeSpeedLimitSettings({
    base: { download: 100, upload: 10 },
    alt: { download: 50, upload: 5 },
  }),
});

/**
 * 创建限速服务
 * @param state 可变更设置
 * @param now 当前时间
 * @returns 服务、RPC 与保存函数
 */
const createService = (
  state: { settings: SpeedLimitSettings },
  now: () => Date = () => new Date('2026-01-01T12:00:00'),
) => {
  const changeGlobalOption = jest.fn().mockResolvedValue('OK');
  const service = new SpeedLimitService({
    getSettings: () => state.settings,
    saveSettings: (patch) => {
      state.settings = applySpeedLimitPatch(state.settings, patch);
      return state.settings;
    },
    rpc: { changeGlobalOption },
    isEngineReady: () => true,
    now,
  });
  return { service, changeGlobalOption };
};

describe('SpeedLimitService', () => {
  it('下发全局限速到注入的 aria2 RPC', async () => {
    const state = createState();
    const { service, changeGlobalOption } = createService(state);

    await service.setProfile({ base: { download: 200, upload: 20 } });
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '200',
      'max-overall-upload-limit': '20',
    });

    const stuck = await service.recompute();
    expect(stuck).toBeUndefined();
    expect(changeGlobalOption).toHaveBeenCalledTimes(1);
  });

  it('日程进入生效时段切到低速档，结束后恢复常规档', async () => {
    const state = createState();
    state.settings = normalizeSpeedLimitSettings({
      ...state.settings,
      turtle: 'auto',
      auto: {
        schedule: {
          enabled: true,
          from: '23:00',
          to: '07:00',
          days: [],
        },
      },
    });
    let current = new Date('2026-01-01T23:30:00');
    const { service, changeGlobalOption } = createService(state, () => current);

    const night = service.getState();
    expect(night.scheduleActive).toBe(true);
    expect(night.activeReason).toBe('schedule');
    expect(night.effective).toEqual({ download: 50, upload: 5 });

    await service.apply();
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '50',
      'max-overall-upload-limit': '5',
    });

    current = new Date('2026-01-01T12:00:00');
    const day = service.getState();
    expect(day.scheduleActive).toBe(false);
    expect(day.effective).toEqual({ download: 100, upload: 10 });

    await service.apply();
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '100',
      'max-overall-upload-limit': '10',
    });
  });

  it('turtle 开关切换低速档并可恢复到常规档', async () => {
    const state = createState();
    const { service, changeGlobalOption } = createService(state);

    const on = await service.setTurtle('on');
    expect(on.turtle).toBe('on');
    expect(on.activeReason).toBe('turtle');
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '50',
      'max-overall-upload-limit': '5',
    });

    const off = await service.setTurtle('off');
    expect(off.turtle).toBe('off');
    expect(off.effective).toEqual({ download: 100, upload: 10 });
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '100',
      'max-overall-upload-limit': '10',
    });
  });

  it('强制应用会重新下发相同档位', async () => {
    const state = createState();
    const { service, changeGlobalOption } = createService(state);

    await service.apply();
    await service.apply();
    expect(changeGlobalOption).toHaveBeenCalledTimes(2);
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '100',
      'max-overall-upload-limit': '10',
    });
  });

  it('引擎未就绪时只计算状态不下发', async () => {
    const state = createState();
    const changeGlobalOption = jest.fn().mockResolvedValue('OK');
    const service = new SpeedLimitService({
      getSettings: () => state.settings,
      saveSettings: (patch) => {
        state.settings = applySpeedLimitPatch(state.settings, patch);
        return state.settings;
      },
      rpc: { changeGlobalOption },
      isEngineReady: () => false,
    });

    const stateView = await service.setProfile({ base: { download: 300 } });
    expect(stateView.effective.download).toBe(300);
    expect(changeGlobalOption).not.toHaveBeenCalled();
  });
});
