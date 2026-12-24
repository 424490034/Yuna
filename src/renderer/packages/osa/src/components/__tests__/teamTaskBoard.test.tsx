import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import TeamTaskBoard from '../TeamTaskBoard';
import type { Chat, TeamTaskView } from '../../types';
import { formatTeamTaskTime } from '../../utils/teamTaskTree';

// 用固定 Bot 列表顶替真实 store，避免组件测试依赖网络数据
jest.mock('../../store', () => ({
  useStore: (selector: (state: { bots: { id: number; name: string }[] }) => unknown) =>
    selector({ bots: [{ id: 12, name: 'Dev' }, { id: 34, name: 'Lead' }, { id: 56, name: 'QA' }] }),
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

// 快照响应形状
type SnapshotReply = { ok: boolean; snapshot?: { tasks?: TeamTaskView[] }; error?: string };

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

// 把假的 saTeam 桥挂到 window.electron 上
function installBridge(invoke: (action: string, env: unknown) => Promise<SnapshotReply>) {
  // 取消订阅替身，用来断言 cleanup 被调用
  const unsubscribe = jest.fn();
  // 订阅替身：记录回调，测试里可手动推事件帧
  const subscribe = jest.fn((_listener: (frame: unknown) => void) => unsubscribe);
  (window as unknown as { electron?: unknown }).electron = { saTeam: { invoke, subscribe } };
  return { subscribe, unsubscribe };
}

// 清理 window.electron，避免测试之间互相影响
afterEach(() => {
  delete (window as unknown as { electron?: unknown }).electron;
});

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
});
