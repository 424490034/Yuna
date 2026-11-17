/**
 * @jest-environment node
 */
// info P3 接线证据：批准记录写入、执行参考门禁与暂停关闭待审均接入真实链路。

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 会话 RPC 源码 */
const rpcSource = readFileSync(
  join(__dirname, '..', '..', '..', '..', 'nodeServer', 'server', 'ideAsync', 'chatRpc.ts'),
  'utf8',
);

/** 计划向导动作源码 */
const wizardSource = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    'renderer',
    'packages',
    'ide',
    'src',
    'features',
    'yuna',
    'hooks',
    'usePlanWizardActions.ts',
  ),
  'utf8',
);

/** 主工作区源码（暂停边界调用） */
const workspaceSource = readFileSync(
  join(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    '..',
    '..',
    'renderer',
    'packages',
    'ide',
    'src',
    'features',
    'yuna',
    'components',
    'AppMainWorkspace.tsx',
  ),
  'utf8',
);

describe('P3 计划审批门禁接线', () => {
  it('主进程显式批准入口与暂停入口存在', () => {
    expect(rpcSource).toContain("case 'plan:approve'");
    expect(rpcSource).toContain("case 'plan:pause'");
    expect(rpcSource).toContain('cancelPlanQuestionsForThread(threadId)');
  });

  it('执行载荷经批准记录门禁后才进入轮次与计划落盘', () => {
    expect(rpcSource).toContain('gatePlanExecute(threadId, rawPlanExecute)');
    expect(rpcSource).toContain('recordPlanModeTransition(threadId, turnMode)');
    expect(rpcSource.indexOf('gatePlanExecute(threadId, rawPlanExecute)')).toBeLessThan(
      rpcSource.indexOf('saveApprovedPlanToWorkspace(workspaceRoot, planExecute)'),
    );
  });

  it('渲染层执行前记录批准，离开计划模式即暂停', () => {
    expect(wizardSource).toContain("shell.invoke('plan:approve'");
    expect(workspaceSource).toContain("shell?.invoke('plan:pause'");
  });
});
