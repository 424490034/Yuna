/**
 * @jest-environment node
 */
// info 用量统计版本推送：写入请求版本递增，首次立即生效，并向存活窗口广播版本载荷
import { BrowserWindow } from 'electron';
import {
  disposeUsageStatsPush,
  notifyUsageStatsChanged,
  USAGE_STATS_CHANGED_CHANNEL,
} from '../usageStatsPush';

jest.mock('electron', () => ({
  BrowserWindow: { getAllWindows: jest.fn(() => []) },
}));

describe('usageStatsPush 用量版本推送', () => {
  it('首次请求立即递增版本并广播给存活窗口', () => {
    const send = jest.fn();
    (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([
      { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } },
    ]);
    notifyUsageStatsChanged();
    // info 节流器起始版本为 1，首次请求不在节流窗内，立即递增为 2 并广播
    expect(send).toHaveBeenCalledWith(USAGE_STATS_CHANGED_CHANNEL, { version: 2 });
  });

  it('无存活窗口时请求不抛错', () => {
    (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([]);
    expect(() => notifyUsageStatsChanged()).not.toThrow();
  });

  it('释放节流器后挂起广播不再补发且可重复释放', () => {
    jest.useFakeTimers();
    try {
      const send = jest.fn();
      (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([]);
      // info 立即递增一次（进入节流窗），随后窗口内第二次请求挂起定时器
      notifyUsageStatsChanged();
      (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([
        { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } },
      ]);
      notifyUsageStatsChanged();
      jest.advanceTimersByTime(500);
      expect(send).not.toHaveBeenCalled();
      // info dispose 释放挂起定时器：窗口结束后也不补发（退出清理语义）
      expect(() => disposeUsageStatsPush()).not.toThrow();
      expect(() => disposeUsageStatsPush()).not.toThrow();
      jest.advanceTimersByTime(5000);
      expect(send).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
