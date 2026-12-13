/**
 * cleanseService 工作区诊断安全门测试：操作者关闭时拒绝执行项目检查器。
 */

import { startCleanseRun } from '../cleanseService';
import { makeDeps } from './helpers/cleanseServiceFixture';

describe('startCleanseRun 工作区诊断安全门', () => {
  it('操作者关闭时拒绝启动', async () => {
    const deps = makeDeps();
    deps.isWorkspaceDiagnosticsEnabled = () => false;
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't1' });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('workspace-diagnostics-disabled');
    expect(deps.events).toHaveLength(0);
  });

  it('操作者开启时正常启动', async () => {
    const deps = makeDeps();
    deps.isWorkspaceDiagnosticsEnabled = () => true;
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't2' });
    expect(res.ok).toBe(true);
  });
});
