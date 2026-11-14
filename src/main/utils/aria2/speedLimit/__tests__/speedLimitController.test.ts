import { SpeedLimitController } from '../speedLimitController';
import { applySpeedLimitPatch, normalizeSpeedLimitSettings } from '../settings';
import type { SpeedLimitSettings } from '../types';

/**
 * 创建设置
 * @returns 设置
 */
const createSettings = (): SpeedLimitSettings =>
  normalizeSpeedLimitSettings({
    base: { download: 100, upload: 10 },
    alt: { download: 50, upload: 5 },
  });

describe('SpeedLimitController', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('引擎未就绪时只发送状态事件，不下发限速', async () => {
    let settings = createSettings();
    const applyLimits = jest.fn().mockResolvedValue(undefined);
    const emit = jest.fn();
    const controller = new SpeedLimitController({
      getSettings: () => settings,
      saveSettings: (patch) => {
        settings = applySpeedLimitPatch(settings, patch);
        return settings;
      },
      applyLimits,
      isEngineReady: () => false,
      emit,
    });

    await controller.recompute();
    expect(applyLimits).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ activeReason: 'base' }),
    );
  });

  it('引擎就绪时下发限速并避免重复下发', async () => {
    let settings = createSettings();
    const applyLimits = jest.fn().mockResolvedValue(undefined);
    const controller = new SpeedLimitController({
      getSettings: () => settings,
      saveSettings: (patch) => {
        settings = applySpeedLimitPatch(settings, patch);
        return settings;
      },
      applyLimits,
      isEngineReady: () => true,
      emit: jest.fn(),
    });

    await controller.recompute();
    await controller.recompute();
    expect(applyLimits).toHaveBeenCalledTimes(1);
    expect(applyLimits).toHaveBeenCalledWith({ download: 100, upload: 10 });
  });

  it('引擎就绪事件强制重新下发相同档位', async () => {
    let settings = createSettings();
    const applyLimits = jest.fn().mockResolvedValue(undefined);
    const controller = new SpeedLimitController({
      getSettings: () => settings,
      saveSettings: (patch) => {
        settings = applySpeedLimitPatch(settings, patch);
        return settings;
      },
      applyLimits,
      isEngineReady: () => true,
      emit: jest.fn(),
    });

    await controller.recompute();
    await controller.onEngineReady();
    expect(applyLimits).toHaveBeenCalledTimes(2);
  });

  it('60 秒 tick 会重新计算并下发变化后的档位', async () => {
    jest.useFakeTimers();
    let settings = createSettings();
    const applyLimits = jest.fn().mockResolvedValue(undefined);
    const controller = new SpeedLimitController({
      getSettings: () => settings,
      saveSettings: (patch) => {
        settings = applySpeedLimitPatch(settings, patch);
        return settings;
      },
      applyLimits,
      isEngineReady: () => true,
      emit: jest.fn(),
    });

    controller.start();
    await Promise.resolve();
    expect(applyLimits).toHaveBeenCalledTimes(1);

    settings = applySpeedLimitPatch(settings, {
      base: { download: 200, upload: 20 },
    });
    await jest.advanceTimersByTimeAsync(60_000);
    expect(applyLimits).toHaveBeenCalledWith({ download: 200, upload: 20 });
    controller.stop();
  });

  it('setTurtle 会持久化并切换低速档位', async () => {
    let settings = createSettings();
    const applyLimits = jest.fn().mockResolvedValue(undefined);
    const controller = new SpeedLimitController({
      getSettings: () => settings,
      saveSettings: (patch) => {
        settings = applySpeedLimitPatch(settings, patch);
        return settings;
      },
      applyLimits,
      isEngineReady: () => true,
      emit: jest.fn(),
    });

    const state = await controller.setTurtle('on');
    expect(state.turtle).toBe('on');
    expect(applyLimits).toHaveBeenLastCalledWith({
      download: 50,
      upload: 5,
    });
  });
});
