/**
 * @jest-environment node
 */
import type { EngineInfo, GlobalStats } from '../core/types';
import { MDXP_FEATURE_REPORT, resolveEngineState } from '../mdxp/engineMapper';
import { toProgressPhase } from '../mdxp/sse';
import { toMdxpStats } from '../mdxp/statsMapper';
import type {
  MdxpEngineState,
  MdxpProgressPhase,
  MdxpTaskStatus,
} from '../mdxp/types';

/** 示例统计 */
const stats: GlobalStats = {
  downloadSpeed: 1024,
  uploadSpeed: 32,
  numActive: 2,
  numWaiting: 3,
  numStopped: 4,
  numStoppedTotal: 5,
};

describe('mdxp stats mapper', () => {
  it('新增标准字段并保留旧字段', () => {
    expect(toMdxpStats(stats)).toEqual({
      downloadSpeed: 1024,
      uploadSpeed: 32,
      numActive: 2,
      numWaiting: 3,
      numStopped: 4,
      numStoppedTotal: 5,
      totalDownloadSpeed: 1024,
      totalUploadSpeed: 32,
      activeTasks: 2,
      waitingTasks: 3,
      stoppedTasks: 4,
    });
  });
});

describe('mdxp engine state', () => {
  it('覆盖 stopped/starting/ready/restarting/failed', () => {
    const cases: Array<[EngineInfo, MdxpEngineState]> = [
      [
        { reachable: true, version: '1.37.0', error: '' },
        'ready',
      ],
      [
        { reachable: false, version: '', error: 'aria2 已停止' },
        'stopped',
      ],
      [
        { reachable: false, version: '', error: '正在启动 aria2' },
        'starting',
      ],
      [
        { reachable: false, version: '', error: 'engine restarting' },
        'restarting',
      ],
      [
        { reachable: false, version: '', error: 'connection refused' },
        'failed',
      ],
    ];
    for (const [info, expected] of cases) {
      expect(resolveEngineState(info)).toBe(expected);
    }
  });

  it('能力报告声明不支持删除文件', () => {
    expect(MDXP_FEATURE_REPORT.taskList).toBe(true);
    expect(MDXP_FEATURE_REPORT.events).toBe(true);
    expect(MDXP_FEATURE_REPORT.removeFiles).toBe(false);
  });
});

describe('mdxp progress phase', () => {
  it('将八值任务状态映射到四值阶段', () => {
    const cases: Array<[MdxpTaskStatus, MdxpProgressPhase]> = [
      ['queued', 'queued'],
      ['fetching_metadata', 'queued'],
      ['paused', 'queued'],
      ['downloading', 'downloading'],
      ['seeding', 'downloading'],
      ['finalizing', 'finalizing'],
      ['completed', 'finalizing'],
      ['error', 'finalizing'],
    ];
    const allowed = new Set<MdxpProgressPhase>([
      'queued',
      'downloading',
      'muxing',
      'finalizing',
    ]);
    for (const [status, expected] of cases) {
      const phase = toProgressPhase(status);
      expect(phase).toBe(expected);
      expect(allowed.has(phase)).toBe(true);
    }
  });
});
