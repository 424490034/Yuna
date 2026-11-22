/**
 * 启动设置读取与硬件加速应用
 *
 * @jest-environment node
 */

import { app } from 'electron';
import {
  applyHardwareAccelerationPreference,
  readStartupAppSettings,
} from '../startup';

/** 当前配置记录 */
let record: Record<string, unknown> = {};

jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({
    get: (key: string, fallback: unknown) =>
      key in record ? record[key] : fallback,
  })),
);

jest.mock('electron', () => ({
  app: {
    disableHardwareAcceleration: jest.fn(),
  },
}));

jest.mock('../../aria2/utils', () => ({
  getConfigBasePath: () => 'C:/data',
}));

/** Electron 应用模拟句柄 */
const appMock = app as unknown as {
  disableHardwareAcceleration: jest.Mock;
};

describe('启动应用设置', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    record = {};
  });

  it('默认启用硬件加速且不关闭 GPU', () => {
    expect(readStartupAppSettings()).toEqual(
      expect.objectContaining({ hardwareAcceleration: true }),
    );
    expect(applyHardwareAccelerationPreference()).toBe(true);
    expect(appMock.disableHardwareAcceleration).not.toHaveBeenCalled();
  });

  it('配置关闭硬件加速时立即禁用', () => {
    record = {
      'hardware-acceleration': false,
      'start-minimized': true,
      'tray-theme': 'dark',
    };
    const settings = readStartupAppSettings();
    expect(settings.hardwareAcceleration).toBe(false);
    expect(settings.startMinimized).toBe(true);
    expect(settings.trayTheme).toBe('dark');
    expect(applyHardwareAccelerationPreference()).toBe(false);
    expect(appMock.disableHardwareAcceleration).toHaveBeenCalled();
  });
});
