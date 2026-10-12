/**
 * @jest-environment node
 */
// info 用量统计写入与版本推送的接线：两类写入路径均触发版本递增请求
import {
  recordUsageEvent,
  recordAgentLineDelta,
  clearIdeUsageStore,
  overrideUsageSettingReaderForTest,
} from './usageStatsService';
import { notifyUsageStatsChanged } from '../stats/usageStatsPush';

jest.mock('../stats/usageStatsPush', () => ({
  notifyUsageStatsChanged: jest.fn(),
}));

describe('usageStatsService 用量版本通知接线', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 开启统计开关并清空存储，保证写入真实落库路径
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    clearIdeUsageStore();
  });

  it('写入用量事件后请求版本递增', () => {
    recordUsageEvent({ at: Date.now(), modelId: 'm', input: 1, output: 1 });
    expect(notifyUsageStatsChanged).toHaveBeenCalled();
  });

  it('写入 agent 行变更后请求版本递增', () => {
    recordAgentLineDelta(Date.now(), 3, 1);
    expect(notifyUsageStatsChanged).toHaveBeenCalled();
  });
});
