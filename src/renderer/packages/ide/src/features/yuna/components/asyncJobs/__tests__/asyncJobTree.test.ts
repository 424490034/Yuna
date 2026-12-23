/** asyncJobTree 测试：按父代理嵌套、父结束占位与展示顺序。 */

import type { AsyncJobSnapshot } from '../../../../../../../agent-chat/src/types/asyncJobTypes';
import { asyncJobTreeGuide, buildAsyncJobTree } from '../../../../../../../agent-chat/src/utils/asyncJobTree';

/** 构造任务快照 */
function job(patch: Partial<AsyncJobSnapshot> & { id: string; startTime: number }): AsyncJobSnapshot {
  const base: AsyncJobSnapshot = {
    id: patch.id,
    type: 'bash',
    status: 'running',
    label: patch.id,
    startTime: patch.startTime,
    progressText: '',
    truncated: false,
    widgetInputs: [],
  };
  return { ...base, ...patch };
}

describe('buildAsyncJobTree', () => {
  it('子代理任务按父代理嵌套，子代理内任务挂到代理头下', () => {
    const rows = buildAsyncJobTree([
      job({ id: 'ta-1', type: 'task', agentId: 'ta-1', status: 'running', startTime: 100 }),
      job({ id: 'ta-2', type: 'task', agentId: 'ta-2', parentAgentId: 'ta-1', status: 'completed', startTime: 200 }),
      job({ id: 'j1', agentId: 'ta-1', status: 'running', startTime: 300 }),
    ]);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    expect(byKey.get('ta-1')?.depth).toBe(0);
    expect(byKey.get('ta-2')?.depth).toBe(1);
    expect(byKey.get('j1')?.depth).toBe(1);
    expect(byKey.get('ta-1')?.hasChildren).toBe(true);
  });

  it('父代理任务缺失时保留暗占位承载子任务', () => {
    const rows = buildAsyncJobTree([
      job({ id: 'j1', agentId: 'ta-gone', status: 'running', startTime: 100 }),
    ]);
    expect(rows[0]).toMatchObject({
      key: 'agent:ta-gone',
      placeholder: true,
      hasChildren: true,
      depth: 0,
    });
    expect(rows[1]).toMatchObject({ key: 'j1', depth: 1 });
    expect(asyncJobTreeGuide(rows[1])).toBe('└ ');
  });

  it('运行中子代理优先，其次按开始时间倒序', () => {
    const rows = buildAsyncJobTree([
      job({ id: 'ta-old', type: 'task', agentId: 'ta-old', status: 'completed', startTime: 100 }),
      job({ id: 'ta-live', type: 'task', agentId: 'ta-live', status: 'running', startTime: 50 }),
    ]);
    expect(rows.map((row) => row.key)).toEqual(['ta-live', 'ta-old']);
  });

  it('顶层导轨为空', () => {
    const rows = buildAsyncJobTree([job({ id: 'j1', startTime: 100 })]);
    expect(asyncJobTreeGuide(rows[0])).toBe('');
    expect(rows[0].hasChildren).toBe(false);
  });
});
