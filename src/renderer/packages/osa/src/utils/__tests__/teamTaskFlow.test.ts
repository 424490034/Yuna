import { fetchSubagentFlow, pickFlowSteps } from '../teamTaskFlow';

// 子代理流水的工具函数用例：步骤过滤、截取、状态文案与两跳 fetch 的静默降级
type ResponseLike = { status: number; ok: boolean; json: () => Promise<unknown> };

// 按路径注册响应的 fetch 替身：命中 path 返回 replier(path)，否则 404
function installFetch(replier?: (path: string) => ResponseLike | undefined): jest.Mock {
  const fetchMock = jest.fn((input: RequestInfo | URL) => {
    const path = String(input).replace(/^https?:\/\/[^/]+/, '');
    const reply = replier?.(path);
    return Promise.resolve(reply ?? { status: 404, ok: false, json: () => Promise.resolve({}) });
  });
  window.fetch = fetchMock as unknown as typeof window.fetch;
  return fetchMock;
}

// 每个用例后清理 fetch 替身，避免影响其他文件
afterEach(() => {
  delete (window as unknown as { fetch?: unknown }).fetch;
});

describe('pickFlowSteps', () => {
  it('只保留 tool/note 步骤，并截取末尾 n 条', () => {
    const rows = pickFlowSteps(
      [
        { kind: 'say', title: '说话', status: 'done' },
        { kind: 'tool', title: 't1', status: 'done' },
        { kind: 'note', title: '记一笔', status: 'done' },
        { kind: 'think', title: '思考', status: 'done' },
        { kind: 'tool', title: 't2', status: 'done' },
        { kind: 'tool', title: 't3', status: 'error' },
      ],
      3,
    );
    expect(rows.map((r) => r.title)).toEqual(['记一笔', 't2', 't3']);
  });

  it('失败行标 failed，进行中的行标 running，未知状态原样展示', () => {
    const rows = pickFlowSteps([
      { kind: 'tool', title: 'ok', status: 'done' },
      { kind: 'tool', title: 'bad', status: 'rejected' },
      { kind: 'tool', title: 'busy', status: 'running' },
      { kind: 'note', title: '奇怪', status: 'weird' },
    ]);
    expect(rows[0].failed).toBe(false);
    expect(rows[0].running).toBe(false);
    // 状态文案走 i18n：中文界面「已完成」，英文界面「Done」
    expect(['已完成', 'Done']).toContain(rows[0].statusLabel);
    expect(rows[1].failed).toBe(true);
    expect(rows[2].running).toBe(true);
    expect(rows[3]).toMatchObject({ failed: false, running: false, statusLabel: 'weird' });
  });

  it('空标题兜底为「步骤」，非数组输入返回空列表', () => {
    expect(pickFlowSteps([{ kind: 'tool', title: '  ', status: 'done' }])[0].title).toBe('步骤');
    expect(pickFlowSteps(undefined)).toEqual([]);
    expect(pickFlowSteps('nope' as unknown as Parameters<typeof pickFlowSteps>[0])).toEqual([]);
  });
});

describe('fetchSubagentFlow', () => {
  it('两跳都成功时返回整理后的流水', async () => {
    installFetch((path) => {
      if (path.includes('/osa/api/team/map/task-1')) {
        return { status: 200, ok: true, json: () => Promise.resolve({ osaTask: 501 }) };
      }
      if (path.includes('/osa/api/tasks/501')) {
        return { status: 200, ok: true, json: () => Promise.resolve({ steps: [{ kind: 'tool', title: 'build', status: 'done' }] }) };
      }
      return undefined;
    });
    const rows = await fetchSubagentFlow('task-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: 'build', failed: false, running: false });
    expect(['已完成', 'Done']).toContain(rows[0].statusLabel);
  });

  it('映射 404（没派过子代理）时静默返回空且不拉详情', async () => {
    const fetchMock = installFetch();
    const rows = await fetchSubagentFlow('task-9');
    expect(rows).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/osa/api/team/map/task-9');
  });

  it('网络异常同样静默返回空', async () => {
    window.fetch = jest.fn(() => Promise.reject(new Error('boom'))) as unknown as typeof window.fetch;
    const rows = await fetchSubagentFlow('task-1');
    expect(rows).toEqual([]);
  });

  it('非法编号与缺 fetch 的环境直接返回空', async () => {
    expect(await fetchSubagentFlow('  ')).toEqual([]);
    delete (window as unknown as { fetch?: unknown }).fetch;
    expect(await fetchSubagentFlow('task-1')).toEqual([]);
  });

  it('映射里的任务 id 非法时不拉详情', async () => {
    const fetchMock = installFetch((path) =>
      path.includes('/osa/api/team/map/task-2')
        ? { status: 200, ok: true, json: () => Promise.resolve({ osaTask: 0 }) }
        : undefined,
    );
    const rows = await fetchSubagentFlow('task-2');
    expect(rows).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
