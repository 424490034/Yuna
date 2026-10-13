/**
 * @jest-environment node
 */
// info 用量统计版本推送：写入请求版本递增，首次立即生效，并向存活窗口广播版本载荷
import { BrowserWindow } from 'electron';
import { notifyUsageStatsChanged, USAGE_STATS_CHANGED_CHANNEL } from '../usageStatsPush';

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
});
