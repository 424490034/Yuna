// info edgeViewRegistry 纯逻辑单测：视图注册/生命周期事件/audience 隔离/旧监听解绑
// info 覆盖：注册触发创建事件、重复注册不重复广播、audience 追加去重、共享态查询、
// info 注销触发销毁事件，以及 webContents 重建时先解绑旧监听再挂接新监听（f11 修复）。

import { EventEmitter } from 'node:events';
import { app } from 'electron';
import { EdgeViewRegistry } from './edgeViewRegistry';
import { EdgeSharingState } from './types';

// info 伪 webContents：EventEmitter + 注册表所需最小接口
class FakeWebContents extends EventEmitter {
  constructor(readonly id: number) {
    super();
  }

  isDestroyed(): boolean {
    return false;
  }

  getTitle(): string {
    return 'Title';
  }
}

// info 已注册的伪 webContents 表（webContents.fromId 据此解析）
const fakeContentsById = new Map<number, FakeWebContents>();

jest.mock('electron', () => ({
  webContents: {
    fromId: (id: number) => fakeContentsById.get(id) ?? null,
  },
  app: {
    on: jest.fn(),
  },
  BrowserWindow: {
    fromWebContents: jest.fn(),
  },
}));

describe('EdgeViewRegistry', () => {
  beforeEach(() => {
    fakeContentsById.clear();
    jest.clearAllMocks();
  });

  test('registerView 建立记录并广播创建事件（含元信息）', () => {
    const registry = new EdgeViewRegistry();
    const contents = new FakeWebContents(101);
    fakeContentsById.set(101, contents);
    const created: Array<{ tabId: string; audiences: readonly unknown[] }> = [];
    const titles: string[] = [];
    registry.onDidCreateView((view) => created.push(view));
    registry.onDidChangeTitle((info) => titles.push(info.title));

    registry.registerView('tab-1', 101, { title: 'Hi', url: 'https://a.com' });

    expect(created).toHaveLength(1);
    expect(created[0].tabId).toBe('tab-1');
    expect(created[0].audiences).toEqual([]);
    expect(titles).toEqual(['Hi']);
    expect(registry.getWebContents('tab-1')).toBe(contents);
  });

  test('同 webContents 重复注册不重复广播创建事件', () => {
    const registry = new EdgeViewRegistry();
    const contents = new FakeWebContents(101);
    fakeContentsById.set(101, contents);
    let createCount = 0;
    registry.onDidCreateView(() => createCount++);

    registry.registerView('tab-1', 101);
    registry.registerView('tab-1', 101);

    expect(createCount).toBe(1);
  });

  test('webContents 重建时先解绑旧监听再挂接新监听（f11 修复）', () => {
    const registry = new EdgeViewRegistry();
    const oldContents = new FakeWebContents(101);
    const newContents = new FakeWebContents(102);
    fakeContentsById.set(101, oldContents);
    fakeContentsById.set(102, newContents);

    registry.registerView('tab-1', 101);
    expect(oldContents.listenerCount('page-title-updated')).toBe(1);
    expect(oldContents.listenerCount('did-navigate')).toBe(1);

    registry.registerView('tab-1', 102);

    // info 旧 webContents 监听已解绑，新 webContents 已挂接
    expect(oldContents.listenerCount('page-title-updated')).toBe(0);
    expect(oldContents.listenerCount('did-navigate')).toBe(0);
    expect(newContents.listenerCount('page-title-updated')).toBe(1);
    expect(newContents.listenerCount('did-navigate-in-page')).toBe(1);
    expect(registry.getWebContents('tab-1')).toBe(newContents);
  });

  test('setAudience 追加去重并广播变更', () => {
    const registry = new EdgeViewRegistry();
    const contents = new FakeWebContents(101);
    fakeContentsById.set(101, contents);
    registry.registerView('tab-1', 101);
    let broadcastCount = 0;
    const audiencesByCall: Array<readonly { sessionId?: string }[]> = [];
    registry.onDidChangeAudience((info) => {
      broadcastCount++;
      audiencesByCall.push(info.audiences as readonly { sessionId?: string }[]);
    });

    registry.setAudience('tab-1', { type: 'agent', sessionId: 's1' });
    // info 相同 audience 重复追加应忽略（不重复广播）
    registry.setAudience('tab-1', { type: 'agent', sessionId: 's1' });
    registry.setAudience('tab-1', { type: 'agent', sessionId: 's2' });

    expect(broadcastCount).toBe(2);
    expect(audiencesByCall[1].map((a) => a.sessionId)).toEqual(['s1', 's2']);
  });

  test('getSharingState 返回三种状态', () => {
    const registry = new EdgeViewRegistry();
    const contents = new FakeWebContents(101);
    fakeContentsById.set(101, contents);

    // info 未知视图：不可用
    expect(registry.getSharingState('missing').state).toBe(EdgeSharingState.Unavailable);

    registry.registerView('tab-1', 101);
    // info 无 audience：未共享
    expect(registry.getSharingState('tab-1').state).toBe(EdgeSharingState.NotShared);

    registry.setAudience('tab-1', { type: 'agent', sessionId: 's1' });
    // info 有 audience：已共享
    expect(registry.getSharingState('tab-1').state).toBe(EdgeSharingState.Shared);
  });

  test('unregisterView 移除记录并广播销毁事件', () => {
    const registry = new EdgeViewRegistry();
    const contents = new FakeWebContents(101);
    fakeContentsById.set(101, contents);
    registry.registerView('tab-1', 101);
    const destroyed: string[] = [];
    registry.onDidDestroyView((tabId) => destroyed.push(tabId));

    registry.unregisterView('tab-1');

    expect(destroyed).toEqual(['tab-1']);
    expect(registry.getWebContents('tab-1')).toBeUndefined();
  });

  test('initialize 幂等且 app 仅绑定一次 web-contents-created', () => {
    const registry = new EdgeViewRegistry();
    registry.initialize();
    registry.initialize();
    expect(app.on).toHaveBeenCalledTimes(1);
    expect(app.on).toHaveBeenCalledWith('web-contents-created', expect.any(Function));
  });

  test('audience 留档容量受限，超出后最旧条目重建不再恢复授权', () => {
    const registry = new EdgeViewRegistry();
    // info tabId 唯一不复用，留档 65 条触发容量上限（64）逐出最旧
    for (let i = 0; i < 65; i += 1) {
      const contents = new FakeWebContents(1000 + i);
      fakeContentsById.set(1000 + i, contents);
      const tabId = `tab-${i}`;
      registry.registerView(tabId, 1000 + i);
      registry.setAudience(tabId, { type: 'agent', sessionId: 's1' });
      registry.unregisterView(tabId);
    }
    // info tab-0 为最早留档：重建时不再恢复授权（NotShared）
    const rebuilt = new FakeWebContents(2000);
    fakeContentsById.set(2000, rebuilt);
    registry.registerView('tab-0', 2000);
    expect(registry.getSharingState('tab-0').state).toBe(EdgeSharingState.NotShared);
    // info 最新留档仍在：重建时恢复授权（Shared）
    const newest = new FakeWebContents(2001);
    fakeContentsById.set(2001, newest);
    registry.registerView('tab-64', 2001);
    expect(registry.getSharingState('tab-64').state).toBe(EdgeSharingState.Shared);
  });
});
