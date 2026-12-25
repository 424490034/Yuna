import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import TeamTaskBoard from '../TeamTaskBoard';
import type { Chat, TeamTaskView } from '../../types';
import { formatTeamTaskTime } from '../../utils/teamTaskTree';
import type { TeamMemberStat } from '../../utils/teamMemberStats';

// 用固定 Bot 列表顶替真实 store，避免组件测试依赖网络数据；
// api 用 window.fetch 直接发请求（osa 反代前缀 + !ok 抛错），子代理流水的拉取走这里
jest.mock('../../store', () => ({
  useStore: (selector: (state: { bots: { id: number; name: string }[] }) => unknown) =>
    selector({ bots: [{ id: 12, name: 'Dev' }, { id: 34, name: 'Lead' }, { id: 56, name: 'QA' }] }),
  api: async <T,>(path: string): Promise<T> => {
    const response = await window.fetch(`http://127.0.0.1:14520${path.startsWith('/osa/') ? path : `/osa${path}`}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data as { detail?: string }).detail || `请求失败（${response.status}）`);
    return data as T;
  },
}));

// 测试用群聊：协调者是 Bot 34
const CHAT: Chat = {
  id: 1,
  kind: 'group',
  title: '测试群',
  bot_ids: [12, 34, 56],
  pinned: 0,
  updated: 0,
  preview: '',
  lead: 34,
  image: null,
  team_enabled: true,
};

// 最近活动时间设为半分钟前，渲染时稳定显示“刚刚”
const RECENT = Date.now() - 30_000;

// 两条任务：task-2 是 task-1 的子任务，并带依赖
const TASKS: TeamTaskView[] = [
  {
    id: 'task-1',
    title: '设计页面',
    detail: '',
    status: 'in_progress',
    owner: 'sub:12/sub-1',
    dependsOn: [],
    revision: 2,
    updatedAt: RECENT,
    createdAt: 1,
  },
  {
    id: 'task-2',
    title: '实现接口',
    detail: '',
    status: 'pending',
    owner: '12',
    dependsOn: ['task-1'],
    revision: 1,
    updatedAt: RECENT,
    createdAt: 2,
    parentTaskId: 'task-1',
  },
];

// 带详情/创建者/写范围/依赖的任务：展开详情用例
const TASKS_WITH_DETAIL: TeamTaskView[] = [
  {
    id: 'task-1',
    title: '设计页面',
    detail: '先出线框\n再补交互说明',
    status: 'in_progress',
    owner: 'sub:12/sub-1',
    dependsOn: [],
    revision: 2,
    updatedAt: RECENT,
    createdAt: 1,
    createdBy: 'lead',
  },
  {
    id: 'task-2',
    title: '实现接口',
    detail: '',
    status: 'pending',
    owner: '12',
    dependsOn: ['task-1'],
    revision: 1,
    updatedAt: RECENT,
    createdAt: 2,
    parentTaskId: 'task-1',
    writeScopes: ['work/src'],
  },
];

// 快照/画像响应形状
type SnapshotReply = { ok: boolean; snapshot?: { tasks?: TeamTaskView[] }; stats?: TeamMemberStat[]; error?: string };

// 可手动决议的 Promise，用来观察请求期间界面状态
interface Deferred<T> {
  // 等待中的结果
  promise: Promise<T>;
  // 决议结果
  resolve: (value: T) => void;
}

// 创建一个可手动决议的 Promise
function deferred<T>(): Deferred<T> {
  // 先占位，创建 Promise 后替换为真正的 resolve
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// 把假的 saTeam 桥挂到 window.electron 上；stats 单独供给，避免影响用例里的快照调用计数
function installBridge(invoke: (action: string, env: unknown) => Promise<SnapshotReply>, stats: TeamMemberStat[] = []) {
  // 取消订阅替身，用来断言 cleanup 被调用
  const unsubscribe = jest.fn();
  // 订阅替身：记录回调，测试里可手动推事件帧
  const subscribe = jest.fn((_listener: (frame: unknown) => void) => unsubscribe);
  // 桥调用：画像请求直接返回给定 stats，其余动作交给用例替身
  const call = jest.fn((action: string, env: unknown): Promise<SnapshotReply> =>
    action === 'team.stats' ? Promise.resolve({ ok: true, stats }) : invoke(action, env),
  );
  (window as unknown as { electron?: unknown }).electron = { saTeam: { invoke: call, subscribe } };
  return { subscribe, unsubscribe, invoke: call };
}

// 清理 window.electron，避免测试之间互相影响
afterEach(() => {
  delete (window as unknown as { electron?: unknown }).electron;
});

// 子代理流水测试替身：按路径记 fetch 调用，可注入映射与详情响应
function installFetch(mapReply?: unknown, detailReply?: unknown) {
  const fetchMock = jest.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/team/map/')) return Promise.resolve(mapReply ?? { status: 404, ok: false, json: () => Promise.resolve({}) });
    return Promise.resolve(detailReply ?? { status: 404, ok: false, json: () => Promise.resolve({}) });
  });
  window.fetch = fetchMock as unknown as typeof window.fetch;
  return fetchMock;
}

describe('TeamTaskBoard', () => {
  it('初次加载期间禁用刷新按钮并显示加载文案，随后渲染树形任务信息', async () => {
    const reply = deferred<SnapshotReply>();
    const calls: Array<{ action: string; env: unknown }> = [];
    installBridge((action, env) => {
      calls.push({ action, env });
      return reply.promise;
    });

    render(<TeamTaskBoard chat={CHAT} />);

    const button = screen.getByRole('button', { name: /Refresh(ing)? team tasks|刷新团队任务/ });
    expect(button).toBeDisabled();
    expect(screen.getByText(/正在加载团队任务…|Loading team tasks…/)).toBeTruthy();
    fireEvent.click(button);
    expect(calls).toHaveLength(1);

    await act(async () => {
      reply.resolve({ ok: true, snapshot: { tasks: TASKS } });
    });

    await screen.findByText('设计页面');
    expect(calls[0]).toEqual({
      action: 'team.snapshot',
      env: { teamId: 'sa-group:1', actorId: 'lead', payload: {} },
    });
    expect(button).not.toBeDisabled();

    // 状态、owner 路径、依赖、revision 与活动时间都可见
    expect(screen.getByText('进行中')).toBeTruthy();
    expect(screen.getByText('待认领')).toBeTruthy();
    expect(screen.getByText('member-1 / sub-1')).toBeTruthy();
    // member-1（Dev）同时出现在负载条与任务卡
    expect(screen.getAllByText('member-1（Dev）').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('依赖 task-1')).toBeTruthy();
    expect(screen.getByText('r2')).toBeTruthy();

    // 最近活动时间的人可读文案，以及 title 上的完整时间
    const activity = screen.getAllByText('刚刚');
    expect(activity).toHaveLength(2);
    expect(activity[0].closest('.team-task-time')?.getAttribute('title')).toBe(formatTeamTaskTime(RECENT));

    // 顶层与子任务通过 data-depth 体现父子缩进
    expect(screen.getByText('设计页面').closest('li')?.getAttribute('data-depth')).toBe('0');
    expect(screen.getByText('实现接口').closest('li')?.getAttribute('data-depth')).toBe('1');
  });

  it('只在本团队 team/ 前缀事件到来时重新拉取，卸载时取消订阅', async () => {
    let callCount = 0;
    const invoke = jest.fn((_action: string, _env: unknown) => {
      callCount += 1;
      return Promise.resolve(
        callCount === 1
          ? { ok: true, snapshot: { tasks: [] } }
          : { ok: true, snapshot: { tasks: [TASKS[0]] } },
      );
    });
    const bridge = installBridge(invoke);

    const { unmount } = render(<TeamTaskBoard chat={CHAT} />);

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    await screen.findByText(/No team tasks yet|还没有团队任务/);
    expect(bridge.subscribe).toHaveBeenCalledTimes(1);

    // 取出组件注册的事件回调
    const listener = bridge.subscribe.mock.calls[0][0];

    act(() => listener({ teamId: 'sa-group:2', type: 'team/task' }));
    act(() => listener({ teamId: 'sa-group:1', type: 'chat/message' }));
    expect(invoke).toHaveBeenCalledTimes(1);

    act(() => listener({ teamId: 'sa-group:1', type: 'team/task' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    await screen.findByText('设计页面');

    unmount();
    expect(bridge.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('刷新期间按钮禁用防重复，完成后恢复可用', async () => {
    const second = deferred<SnapshotReply>();
    let callCount = 0;
    const invoke = jest.fn((_action: string, _env: unknown) => {
      callCount += 1;
      return callCount === 1
        ? Promise.resolve({ ok: true, snapshot: { tasks: [TASKS[0]] } })
        : second.promise;
    });
    installBridge(invoke);

    render(<TeamTaskBoard chat={CHAT} />);
    await screen.findByText('设计页面');

    const button = screen.getByRole('button', { name: /Refresh team tasks|刷新团队任务/ });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(button).toBeDisabled();

    // 请求期间再点不会发出第三个请求
    fireEvent.click(button);
    expect(invoke).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve({ ok: true, snapshot: { tasks: TASKS } });
    });
    await screen.findByText('实现接口');
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it('空状态与错误状态文案清楚，且都不会显示空白', async () => {
    installBridge(() => Promise.resolve({ ok: true, snapshot: { tasks: [] } }));
    const { unmount } = render(<TeamTaskBoard chat={CHAT} />);
    expect(await screen.findByText(/No team tasks yet|还没有团队任务/)).toBeTruthy();
    unmount();

    installBridge(() => Promise.resolve({ ok: false, error: '团队模式未开启' }));
    const errorView = render(<TeamTaskBoard chat={CHAT} />);
    expect((await screen.findByRole('alert')).textContent).toBe('团队模式未开启');
    expect(screen.queryByText(/No team tasks yet|还没有团队任务/)).toBeNull();
    errorView.unmount();

    // 没有 preload 桥时给出明确提示而不是静默空白
    delete (window as unknown as { electron?: unknown }).electron;
    render(<TeamTaskBoard chat={CHAT} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Team tasks aren't available|当前窗口没有团队任务接口/);
  });

  it('点击任务卡展开显示详情（detail/createdBy/依赖状态），再点击收起', async () => {
    // jsdom 没有 scrollIntoView，挂替身以便断言展开时的平滑滚动
    const scrollIntoView = jest.fn();
    (window.HTMLElement.prototype as unknown as { scrollIntoView?: (...args: unknown[]) => void }).scrollIntoView = scrollIntoView;
    installBridge(() => Promise.resolve({ ok: true, snapshot: { tasks: TASKS_WITH_DETAIL } }));

    render(<TeamTaskBoard chat={CHAT} />);
    await screen.findByText('设计页面');

    // 初始不渲染详情
    expect(screen.queryByText(/详情|Details/)).toBeNull();

    // 点击 task-1 卡头展开
    const toggle1 = screen.getByText('设计页面').closest('.team-task-toggle') as HTMLElement;
    const card1 = toggle1.closest('.team-task-card') as HTMLElement;
    fireEvent.click(toggle1);

    // 详情区出现：全文、创建者、创建时间；卡片与按钮带展开标记
    expect(card1.getAttribute('class')).toContain('is-open');
    expect(toggle1.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/详情|Details/)).toBeTruthy();
    expect(screen.getByText(/先出线框/)).toBeTruthy();
    expect(screen.getByText(/再补交互说明/)).toBeTruthy();
    expect(screen.getByText(/创建者|Creator/)).toBeTruthy();
    expect(screen.getByText('lead')).toBeTruthy();
    expect(screen.getByText(/创建时间|Created/)).toBeTruthy();
    expect(screen.getByText(formatTeamTaskTime(1))).toBeTruthy();

    // 展开时平滑滚动定位到卡片
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });

    // 点击 task-2 卡头展开：依赖逐项带当前状态，写范围逐条列出；task-1 详情保持展开
    const toggle2 = screen.getByText('实现接口').closest('.team-task-toggle') as HTMLElement;
    fireEvent.click(toggle2);
    expect(screen.getByText('task-1 · 进行中')).toBeTruthy();
    expect(screen.getByText('work/src')).toBeTruthy();
    expect(screen.getByText(/先出线框/)).toBeTruthy();

    // 再次点击 task-1 卡头收起；task-2 详情不受影响，收起不触发滚动
    fireEvent.click(toggle1);
    expect(toggle1.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/先出线框/)).toBeNull();
    expect(screen.getByText('task-1 · 进行中')).toBeTruthy();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('展开进行中的任务时拉取子代理流水并渲染在详情区', async () => {
    const fetchMock = installFetch({ status: 200, ok: true, json: () => Promise.resolve({ osaTask: 501 }) }, {
      status: 200,
      ok: true,
      json: () => Promise.resolve({ steps: [{ kind: 'say', title: '先看看任务板', status: 'done' }, { kind: 'tool', title: 'run_tests', status: 'done' }, { kind: 'tool', title: 'patch_file', status: 'error' }] }),
    });
    installBridge(() => Promise.resolve({ ok: true, snapshot: { tasks: TASKS } }));

    render(<TeamTaskBoard chat={CHAT} />);
    await screen.findByText('设计页面');

    // 展开 task-1（in_progress）：详情出现且带「子代理流水」，say 步骤被过滤
    fireEvent.click(screen.getByText('设计页面').closest('.team-task-toggle') as HTMLElement);
    expect(await screen.findByText(/子代理流水|Sub-agent activity/)).toBeTruthy();
    expect(screen.getByText('run_tests')).toBeTruthy();
    const badRow = screen.getByText('patch_file').closest('.team-flow-row');
    expect(badRow?.getAttribute('class')).toContain('bad');
    expect(screen.queryByText('先看看任务板')).toBeNull();
    // 两跳请求都按 osa 反代路径发出
    const calledPaths = fetchMock.mock.calls.map(([url]) => String(url));
    expect(calledPaths.some((p) => p.endsWith('/osa/api/team/map/task-1'))).toBe(true);
    expect(calledPaths.some((p) => p.endsWith('/osa/api/tasks/501'))).toBe(true);
  });

  it('没有映射（404）或 pending 任务时不显示流水小节', async () => {
    const fetchMock = installFetch();
    installBridge(() => Promise.resolve({ ok: true, snapshot: { tasks: TASKS } }));

    render(<TeamTaskBoard chat={CHAT} />);
    await screen.findByText('设计页面');

    // 展开 task-2（pending）：不拉映射也不渲染流水
    fireEvent.click(screen.getByText('实现接口').closest('.team-task-toggle') as HTMLElement);
    expect(screen.getByText(/创建者|Creator/)).toBeTruthy();
    expect(screen.queryByText(/子代理流水|Sub-agent activity/)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // 展开 task-1（in_progress）：映射 404，静默不显示流水
    fireEvent.click(screen.getByText('设计页面').closest('.team-task-toggle') as HTMLElement);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText(/子代理流水|Sub-agent activity/)).toBeNull();
    // 详情区其他字段不受影响（task-1 没有详情字段，展开区只剩空流水）
  });

  it('成员画像展示完成率、三态计数与最近任务（team.stats）', async () => {
    installBridge(() => Promise.resolve({ ok: true, snapshot: { tasks: TASKS } }), [
      {
        id: '12',
        name: 'member-1',
        completed: 2,
        inProgress: 2,
        pending: 0,
        recent: [{ id: 'task-1', title: '设计页面', status: 'completed', updatedAt: RECENT }],
      },
    ]);

    render(<TeamTaskBoard chat={CHAT} />);
    expect(await screen.findByText(/成员画像|Member profiles/)).toBeTruthy();
    expect(screen.getByText(/完成率 50%|Completion rate 50%/)).toBeTruthy();
    expect(screen.getByText(/完成 2 · 进行中 2 · 待认领 0|Done 2 · In progress 2 · Unclaimed 0/)).toBeTruthy();
    expect(screen.getByText(/最近：task-1 设计页面（已完成）|Recent: task-1 设计页面（已完成）/)).toBeTruthy();
  });
});
