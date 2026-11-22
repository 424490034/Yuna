/**
 * @jest-environment node
 */
import {
  SpeedLimitService,
  applySpeedLimitPatch,
  normalizeSpeedLimitSettings,
  type SpeedLimitSettings,
} from '../core/speedLimit';

/** 测试用限速设置 */
interface ScheduleScenario {
  /** 可变更设置 */
  settings: SpeedLimitSettings;
  /** 可变更当前时间 */
  current: Date;
}

/**
 * 创建日程场景
 * @param options 场景选项
 * @returns 场景
 */
const createScenario = (options: {
  schedule: {
    from: string;
    to: string;
    days: number[];
  };
}): ScheduleScenario => ({
  settings: normalizeSpeedLimitSettings({
    base: { download: 1000, upload: 100 },
    alt: { download: 200, upload: 20 },
    turtle: 'auto',
    auto: {
      schedule: { enabled: true, ...options.schedule },
    },
  }),
  current: new Date(2026, 0, 5, 23, 30),
});

/**
 * 创建限速服务
 * @param scenario 场景
 * @returns 服务与 RPC 探针
 */
const createService = (scenario: ScheduleScenario) => {
  const changeGlobalOption = jest.fn().mockResolvedValue('OK');
  const service = new SpeedLimitService({
    getSettings: () => scenario.settings,
    saveSettings: (patch) => {
      scenario.settings = applySpeedLimitPatch(scenario.settings, patch);
      return scenario.settings;
    },
    rpc: { changeGlobalOption },
    isEngineReady: () => true,
    now: () => scenario.current,
  });
  return { service, changeGlobalOption };
};

describe('限速日程跨天与系统时间变化', () => {
  it('跨午夜持续生效，跨天结束后只恢复一次，次日再次进入', async () => {
    const scenario = createScenario({
      schedule: { from: '23:00', to: '07:00', days: [] },
    });
    scenario.current = new Date(2026, 0, 5, 22, 59);
    const { service, changeGlobalOption } = createService(scenario);

    await service.recompute();
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '1000',
      'max-overall-upload-limit': '100',
    });

    scenario.current = new Date(2026, 0, 5, 23, 0);
    await service.recompute();
    expect(changeGlobalOption).toHaveBeenCalledTimes(2);
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '200',
      'max-overall-upload-limit': '20',
    });

    // 窗口内与跨过午夜都不重复下发
    scenario.current = new Date(2026, 0, 5, 23, 30);
    await service.recompute();
    scenario.current = new Date(2026, 0, 6, 0, 30);
    await service.recompute();
    scenario.current = new Date(2026, 0, 6, 6, 59);
    await service.recompute();
    expect(changeGlobalOption).toHaveBeenCalledTimes(2);
    expect(service.getState().scheduleActive).toBe(true);

    // 结束时刻恢复常规档且只下发一次
    scenario.current = new Date(2026, 0, 6, 7, 0);
    await service.recompute();
    scenario.current = new Date(2026, 0, 6, 7, 30);
    await service.recompute();
    expect(changeGlobalOption).toHaveBeenCalledTimes(3);
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '1000',
      'max-overall-upload-limit': '100',
    });
    expect(service.getState().scheduleActive).toBe(false);

    // 次日再次进入窗口
    scenario.current = new Date(2026, 0, 6, 23, 0);
    await service.recompute();
    expect(changeGlobalOption).toHaveBeenCalledTimes(4);
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '200',
      'max-overall-upload-limit': '20',
    });
  });

  it('系统时间向前或向后跳变后按新时间重新计算', async () => {
    const scenario = createScenario({
      schedule: { from: '23:00', to: '07:00', days: [] },
    });
    const { service, changeGlobalOption } = createService(scenario);

    await service.recompute();
    expect(service.getState().effective).toEqual({ download: 200, upload: 20 });

    // 时间被回拨到窗口外
    scenario.current = new Date(2026, 0, 5, 22, 0);
    await service.recompute();
    expect(service.getState().effective).toEqual({
      download: 1000,
      upload: 100,
    });

    // 时间被前跳到次日凌晨窗口内
    scenario.current = new Date(2026, 0, 6, 1, 0);
    await service.recompute();
    expect(service.getState().effective).toEqual({ download: 200, upload: 20 });
    expect(changeGlobalOption).toHaveBeenCalledTimes(3);
  });

  it('跨午夜日程的凌晨部分按开始日星期生效', async () => {
    const scenario = createScenario({
      schedule: { from: '23:00', to: '07:00', days: [1] },
    });

    // 周二凌晨属于周一启动的窗口
    scenario.current = new Date(2026, 0, 6, 2, 0);
    const { service } = createService(scenario);
    expect(service.getState().effective).toEqual({ download: 200, upload: 20 });

    // 周二晚间的窗口不生效
    scenario.current = new Date(2026, 0, 6, 23, 30);
    expect(service.getState().effective).toEqual({
      download: 1000,
      upload: 100,
    });
  });

  it('手动 turtle 覆盖优先于日程，恢复自动后重新跟随日程', async () => {
    const scenario = createScenario({
      schedule: { from: '23:00', to: '07:00', days: [] },
    });
    const { service, changeGlobalOption } = createService(scenario);

    expect(service.getState().activeReason).toBe('schedule');

    const off = await service.setTurtle('off');
    expect(off.turtle).toBe('off');
    expect(off.effective).toEqual({ download: 1000, upload: 100 });

    // 日程仍然命中，但手动覆盖期间不会被日程改回低速
    await service.recompute();
    expect(service.getState().effective).toEqual({
      download: 1000,
      upload: 100,
    });

    const on = await service.setTurtle('on');
    expect(on.activeReason).toBe('turtle');
    expect(on.effective).toEqual({ download: 200, upload: 20 });

    const auto = await service.setTurtle('auto');
    expect(auto.activeReason).toBe('schedule');
    expect(auto.effective).toEqual({ download: 200, upload: 20 });

    // 自动模式下窗口结束恢复常规档
    scenario.current = new Date(2026, 0, 6, 12, 0);
    await service.recompute();
    expect(service.getState().effective).toEqual({
      download: 1000,
      upload: 100,
    });
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '1000',
      'max-overall-upload-limit': '100',
    });
  });
});
