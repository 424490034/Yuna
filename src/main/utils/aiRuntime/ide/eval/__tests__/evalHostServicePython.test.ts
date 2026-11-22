import { normalizeEvalSettings } from '../evalSettingsCore';
import { createEvalHostService } from '../evalHostServiceCore';
import type { EvalHostService } from '../evalHostServiceTypes';
import { createEvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';
import { requireHostOutput } from './helpers/evalHostServiceTestUtils';

describe('evalHostServiceCore Python', () => {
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
  afterEach(async () => {
    service?.dispose();
    service = null;
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    workspace.cleanup();
  });

  it('从设置创建 Python 服务并保持会话状态', async () => {
    // 已启用的 Python 设置
    const settings = normalizeEvalSettings({
      enabled: true,
      language: 'python',
      perCellTimeoutMs: 3000,
      totalBudgetMs: 10000,
    });
    service = createEvalHostService({ settings, baseDir: workspace.root });

    expect(requireHostOutput(await service.run({ code: 'x = 1' })).text).toBe('');
    expect(requireHostOutput(await service.run({ code: 'x + 1' })).text).toBe('2');
    expect(service.status()).toMatchObject({ language: 'python', state: 'ready', cells: 2 });
  });
});
