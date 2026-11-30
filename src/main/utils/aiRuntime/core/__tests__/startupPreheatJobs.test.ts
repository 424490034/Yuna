// info 启动分片预热任务单元测试
// info 覆盖：三个任务按序执行、延迟加载调用路径、行为（调用参数）不变

jest.mock('../../ide/session/sessionTranscriptIndexCore', () => ({
  defaultTranscriptIndexDbPath: (root: string) => `${root}/session-index/transcripts.db`,
}));

jest.mock('../../ide/session/sessionTranscriptIndexDb', () => ({
  openTranscriptIndex: jest.fn(() => ({
    diagnostics: () => ({ mode: 'fts', ftsAvailable: true }),
  })),
}));

jest.mock('../KnowledgeStartupRecovery', () => ({
  KnowledgeStartupRecovery: {
    prewarmIndexConsistency: jest.fn().mockResolvedValue(0),
  },
}));

jest.mock('../../plugins/pluginRegistry', () => ({
  collectPluginsAtRoot: jest.fn().mockResolvedValue([]),
}));

import { KnowledgeStartupRecovery } from '../KnowledgeStartupRecovery';
import { runPreheatJobs } from '../startupPreheat';
import { buildStartupPreheatJobs, STARTUP_PREHEAT_JOB_IDS } from '../startupPreheatJobs';
import { openTranscriptIndex } from '../../ide/session/sessionTranscriptIndexDb';
import { collectPluginsAtRoot } from '../../plugins/pluginRegistry';

describe('startupPreheatJobs', () => {
  // info 每次用例前清理调用记录，避免串扰
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 任务列表按会话索引、知识恢复、插件注册表顺序构造
  it('构造三个预热任务且顺序固定', () => {
    const jobs = buildStartupPreheatJobs({
      sessionsRoot: 'C:/tmp/sessions',
      userPluginsRoot: 'C:/tmp/plugins',
    });
    expect(jobs.map((job) => job.id)).toEqual([
      STARTUP_PREHEAT_JOB_IDS.transcriptIndex,
      STARTUP_PREHEAT_JOB_IDS.knowledgeRecovery,
      STARTUP_PREHEAT_JOB_IDS.pluginRegistry,
    ]);
  });

  // info 预热未执行前不会触达重模块，执行后按原参数调用且全部完成
  it('执行预热时才加载并调用各子系统', async () => {
    const jobs = buildStartupPreheatJobs({
      sessionsRoot: 'C:/tmp/sessions',
      userPluginsRoot: 'C:/tmp/plugins',
    });
    // info 延迟加载：构造任务时不应调用任何重模块
    expect(openTranscriptIndex).not.toHaveBeenCalled();
    expect(KnowledgeStartupRecovery.prewarmIndexConsistency).not.toHaveBeenCalled();
    expect(collectPluginsAtRoot).not.toHaveBeenCalled();

    const summary = await runPreheatJobs({ jobs, budgetMs: 5_000 });

    expect(summary.budgetExhausted).toBe(false);
    expect(summary.results.map((result) => result.status)).toEqual([
      'completed',
      'completed',
      'completed',
    ]);
    // info 行为不变：会话索引库路径与插件根参数保持原有口径
    expect(openTranscriptIndex).toHaveBeenCalledWith(
      'C:/tmp/sessions/session-index/transcripts.db',
    );
    expect(KnowledgeStartupRecovery.prewarmIndexConsistency).toHaveBeenCalledTimes(1);
    expect(collectPluginsAtRoot).toHaveBeenCalledWith({
      root: 'C:/tmp/plugins',
      projectOverrides: {},
      scope: 'user',
    });
  });

  // info 启动耗时基线依赖真实 Electron 启动与模块计数，单测环境无法复现，标记跳过并记录方法
  it.skip('启动 import 图缩减与首窗耗时基线（手工验证）', () => {
    // 方法：
    // 1) 调试启动主进程后，读取 require.cache 的模块键数量作为 ideChatService 加载图规模；
    // 2) 对比接线前后（关闭预热开关）模块数量与首窗 ready 时间；
    // 3) 预热接线后应看到延迟模块在首窗就绪后才出现在 require.cache 中。
  });
});
