import { normalizeEvalSettings } from '../evalSettingsCore';
import { createEvalHostService } from '../evalHostServiceCore';
import type { EvalHostService } from '../evalHostServiceTypes';
import { createEvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';
import { requireHostOutput } from './helpers/evalHostServiceTestUtils';

describe('evalHostServiceConcurrency', () => {
  jest.setTimeout(20000);

  // 测试工作目录
  let workspace: EvalToolBridgeWorkspace;
  // 当前宿主服务
  let service: EvalHostService | null = null;

  // 每个用例前创建隔离目录
  beforeEach(() => {
    workspace = createEvalToolBridgeWorkspace();
  });

  // 每个用例后释放服务并清理目录
  afterEach(() => {
    service?.dispose();
    service = null;
    workspace.cleanup();
  });

  it('并发运行按提交顺序串行执行', async () => {
    // 限制单单元格超时的设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'js',
      perCellTimeoutMs: 100,
      totalBudgetMs: 5000,
    });
    service = createEvalHostService({ settings, baseDir: workspace.root });

    const blocked = service.run({ code: 'await new Promise(() => {})' });
    const next = service.run({ code: '2 + 2' });
    const [blockedResult, nextResult] = await Promise.all([blocked, next]);

    expect(blockedResult.status).toBe('timeout');
    expect(requireHostOutput(nextResult).text).toBe('4');
    expect(service.status()).toMatchObject({ state: 'ready', cells: 2 });
  });
});
