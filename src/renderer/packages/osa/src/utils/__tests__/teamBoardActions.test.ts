import { archiveCompletedTeamTasks, exportTeamWeeklyReport } from '../teamBoardActions'

// 把假的 saTeam 桥挂到 window.electron 上
function installBridge(invoke: (action: string, env: unknown) => Promise<unknown>): void {
  (window as unknown as { electron?: unknown }).electron = { saTeam: { invoke } };
}

afterEach(() => {
  delete (window as unknown as { electron?: unknown }).electron;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('teamBoardActions', () => {
  it('归档：传 sa-group 命名空间并回传归档条数', async () => {
    const invoke = jest.fn(async () => ({ ok: true, archived: 3 }));
    installBridge(invoke);
    await expect(archiveCompletedTeamTasks(7)).resolves.toEqual({ ok: true, archived: 3, error: '' });
    expect(invoke).toHaveBeenCalledWith('team.archive', { teamId: 'sa-group:7', actorId: 'lead', payload: {} });
  });

  it('归档失败与无桥时返回错误文案，不抛异常', async () => {
    installBridge(async () => ({ ok: false, error: '团队模式未开启' }));
    await expect(archiveCompletedTeamTasks(7)).resolves.toEqual({ ok: false, archived: 0, error: '团队模式未开启' });
    delete (window as unknown as { electron?: unknown }).electron;
    const missing = await archiveCompletedTeamTasks(7);
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/团队任务接口|Team tasks/);
  });

  it('导出本周周报：按本周区间请求并触发 Markdown 下载', async () => {
    jest.useFakeTimers();
    const invoke = jest.fn(async () => ({ ok: true, markdown: '# 团队周报' }));
    installBridge(invoke);
    const createObjectURL = jest.fn(() => 'blob:report');
    const revokeObjectURL = jest.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    // 2026-12-23 周三
    const now = new Date(2026, 11, 23, 12, 0).getTime();
    await expect(exportTeamWeeklyReport(7, now)).resolves.toEqual({ ok: true, error: '' });
    expect(invoke).toHaveBeenCalledWith('team.report', expect.objectContaining({ teamId: 'sa-group:7', actorId: 'lead' }));
    const env = (invoke.mock.calls[0] as unknown as [string, { payload: { from: number; to: number } }])[1];
    expect(new Date(env.payload.from).getDate()).toBe(21);
    expect(new Date(env.payload.to).getDate()).toBe(28);
    expect(click).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1500);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:report');
  });

  it('导出失败时不触发下载', async () => {
    installBridge(async () => ({ ok: false, error: '周报时间区间不合法' }));
    const createObjectURL = jest.fn(() => 'blob:report');
    Object.assign(URL, { createObjectURL });
    const result = await exportTeamWeeklyReport(7, new Date(2026, 11, 23, 12, 0).getTime());
    expect(result).toEqual({ ok: false, error: '周报时间区间不合法' });
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
