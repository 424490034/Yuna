import { setTraySpeedText } from '../../tray/status';
import {
  clearAppIndicators,
  computeOverallProgress,
  formatSpeed,
  syncAppIndicators,
} from '../indicators';

/** 当前设置快照 */
let settingsSnapshot = {
  openAtLogin: false,
  startMinimized: false,
  closeAction: 'quit',
  confirmBeforeExit: false,
  hardwareAcceleration: true,
  trayTheme: 'auto',
  traySpeedometer: true,
  showProgressBar: true,
};

/** 主窗口替身 */
const mainWindow = {
  isDestroyed: () => false,
  setProgressBar: jest.fn(),
};

jest.mock('../../tray/status', () => ({
  setTraySpeedText: jest.fn(),
}));

jest.mock('../../nodeServer/mainWindow', () => ({
  __esModule: true,
  default: {
    getMainWindow: () => mainWindow,
  },
}));

jest.mock('../runtime', () => ({
  getAppSettingsSnapshot: () => settingsSnapshot,
}));

/** 托盘模拟句柄 */
const trayMock = {
  setTraySpeedText: setTraySpeedText as unknown as jest.Mock,
};

describe('应用指标同步', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    settingsSnapshot = {
      ...settingsSnapshot,
      traySpeedometer: true,
      showProgressBar: true,
    };
  });

  it('格式化速度与计算整体进度', () => {
    expect(formatSpeed(0)).toBe('0 B/s');
    expect(formatSpeed(1536)).toBe('1.5 KB/s');
    expect(formatSpeed(2 * 1024 * 1024)).toBe('2.0 MB/s');
    expect(
      computeOverallProgress([
        { status: 'active', totalLength: 100, completedLength: 50 },
        { status: 'active', totalLength: 100, completedLength: 100 },
        { status: 'waiting', totalLength: 100, completedLength: 0 },
      ]),
    ).toBe(0.75);
    expect(computeOverallProgress([])).toBe(0);
  });

  it('同步托盘速度与任务栏进度', () => {
    syncAppIndicators({
      tasks: [{ status: 'active', totalLength: 100, completedLength: 25 }],
      downloadSpeed: 1024,
      uploadSpeed: 512,
    });

    expect(trayMock.setTraySpeedText).toHaveBeenCalledWith(
      '↓1.0 KB/s ↑512 B/s',
    );
    expect(mainWindow.setProgressBar).toHaveBeenCalledWith(0.25);
  });

  it('关闭开关时清理托盘与任务栏指标', () => {
    settingsSnapshot = {
      ...settingsSnapshot,
      traySpeedometer: false,
      showProgressBar: false,
    };
    syncAppIndicators({
      tasks: [{ status: 'active', totalLength: 100, completedLength: 50 }],
      downloadSpeed: 1024,
      uploadSpeed: 512,
    });

    expect(trayMock.setTraySpeedText).toHaveBeenCalledWith('');
    expect(mainWindow.setProgressBar).toHaveBeenCalledWith(0);

    clearAppIndicators();
    expect(mainWindow.setProgressBar).toHaveBeenCalledWith(0);
  });
});
