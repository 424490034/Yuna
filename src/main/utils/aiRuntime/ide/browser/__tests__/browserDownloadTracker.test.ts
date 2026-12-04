/**
 * @jest-environment node
 */
// info 下载跟踪状态机测试：用事件替身模拟 will-download / updated / done，不启动 Electron

import * as path from 'node:path';
import type { Session } from 'electron';
import {
  installBrowserDownloadTracker,
  resolveBrowserDownloadDir,
} from '../browserDownloadTracker';

/** 事件监听器 */
type Listener = (...args: unknown[]) => void;

/** 下载项替身 */
class FakeDownloadItem {
  private readonly listeners = new Map<string, Listener[]>();
  state = 'progressing';
  received = 0;
  savePath = '';
  cancelled = false;
  paused = false;
  resumed = false;

  constructor(
    private readonly url: string,
    private readonly filename: string,
    private readonly total: number,
  ) {}

  getURL(): string {
    return this.url;
  }

  getFilename(): string {
    return this.filename;
  }

  getState(): string {
    return this.state;
  }

  getTotalBytes(): number {
    return this.total;
  }

  getReceivedBytes(): number {
    return this.received;
  }

  getSavePath(): string {
    return this.savePath;
  }

  getURLChain(): string[] {
    return [this.url];
  }

  setSavePath(next: string): void {
    this.savePath = next;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    this.resumed = true;
  }

  isPaused(): boolean {
    return this.paused;
  }

  cancel(): void {
    this.cancelled = true;
    this.state = 'cancelled';
    this.emit('done', {}, 'cancelled');
  }

  on(event: string, listener: Listener): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args);
    }
  }

  progress(received: number): void {
    this.received = received;
    this.emit('updated', {}, 'progressing');
  }

  complete(): void {
    this.received = this.total;
    this.state = 'completed';
    this.emit('done', {}, 'completed');
  }
}

/** 会话替身（只记录 will-download 监听） */
function makeSession(): {
  session: Session;
  emitDownload: (item: FakeDownloadItem, referrer?: string) => void;
} {
  const listeners: Listener[] = [];
  const session = {
    on: (event: string, listener: Listener) => {
      if (event === 'will-download') {
        listeners.push(listener);
      }
    },
    getUserAgent: () => 'test-agent',
    cookies: {
      get: async () => [{ name: 'sid', value: 'abc' }],
    },
  };
  return {
    session: session as unknown as Session,
    emitDownload: (item, referrer) => {
      // info 模拟 will-download 的 webContents 参数（来源页 URL 由 getURL 提供）
      const webContents = { getURL: () => referrer ?? '' };
      for (const listener of listeners) {
        listener({}, item, webContents);
      }
    },
  };
}

describe('browserDownloadTracker', () => {
  it('记录 will-download 并跟踪 updated/done 状态', () => {
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session, {
      downloadDir: '/tmp/yuna-downloads',
    });
    const item = new FakeDownloadItem('https://example.com/a.zip', 'a.zip', 100);
    emitDownload(item);

    const records = tracker.list();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      url: 'https://example.com/a.zip',
      filename: 'a.zip',
      state: 'progressing',
      totalBytes: 100,
      receivedBytes: 0,
      completedAt: null,
    });
    const expectedPath = path.join('/tmp/yuna-downloads', 'a.zip');
    expect(records[0].savePath).toBe(expectedPath);
    expect(item.savePath).toBe(expectedPath);

    item.progress(40);
    expect(tracker.list()[0]).toMatchObject({
      state: 'progressing',
      receivedBytes: 40,
    });

    item.complete();
    expect(tracker.list()[0]).toMatchObject({
      state: 'completed',
      receivedBytes: 100,
    });
    expect(tracker.list()[0].completedAt).not.toBeNull();
  });

  it('downloadWait 按 id 等待完成', async () => {
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session);
    const item = new FakeDownloadItem('https://example.com/b.pdf', 'b.pdf', 10);
    emitDownload(item);
    const id = tracker.list()[0].id;
    const pending = tracker.wait(id, 5_000);

    item.complete();
    await expect(pending).resolves.toMatchObject({
      record: { id, state: 'completed' },
      timedOut: false,
    });
  });

  it('downloadWait 缺省等待最近一次下载', async () => {
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session);
    const first = new FakeDownloadItem('https://example.com/1', '1.bin', 1);
    emitDownload(first);
    first.complete();
    const second = new FakeDownloadItem('https://example.com/2', '2.bin', 2);
    emitDownload(second);
    const pending = tracker.wait(undefined, 5_000);

    second.complete();
    await expect(pending).resolves.toMatchObject({
      record: { url: 'https://example.com/2', state: 'completed' },
      timedOut: false,
    });
  });

  it('downloadWait 未知 id 返回空记录', async () => {
    const { session } = makeSession();
    const tracker = installBrowserDownloadTracker(session);
    await expect(tracker.wait('missing', 100)).resolves.toEqual({
      record: null,
      timedOut: false,
    });
  });

  it('downloadWait 超时返回 timedOut', async () => {
    jest.useFakeTimers();
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session);
    const item = new FakeDownloadItem('https://example.com/c', 'c.bin', 5);
    emitDownload(item);

    const pending = tracker.wait(tracker.list()[0].id, 1_000);
    jest.advanceTimersByTime(1_000);
    await expect(pending).resolves.toMatchObject({ timedOut: true });
    jest.useRealTimers();
  });

  it('downloadCancel 触发取消并记录状态', () => {
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session);
    const item = new FakeDownloadItem('https://example.com/d', 'd.bin', 5);
    emitDownload(item);
    const id = tracker.list()[0].id;

    expect(tracker.cancel(id)).toBe(true);
    expect(item.cancelled).toBe(true);
    expect(tracker.list()[0].state).toBe('cancelled');
    expect(tracker.cancel('missing')).toBe(false);
  });

  it('工作区下载目录优先，否则回退临时目录', () => {
    expect(resolveBrowserDownloadDir('/workspace')).toMatch(/yuna[/\\]downloads$/);
    expect(resolveBrowserDownloadDir(null)).toMatch(/yuna-downloads$/);
  });

  it('转交成功时取消原生下载并更新目标路径', async () => {
    const { session, emitDownload } = makeSession();
    const submit = jest.fn(async () => ({
      taskId: 'task-1',
      savePath: '/center/a.zip',
      filename: 'a.zip',
    }));
    const resolve = jest.fn(() => ({ state: 'progressing' as const }));
    const tracker = installBrowserDownloadTracker(session, {
      handoff: { submit, resolve },
    });
    const item = new FakeDownloadItem('https://example.com/a.zip', 'a.zip', 100);
    emitDownload(item);
    await new Promise((resolveReady) => setImmediate(resolveReady));

    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://example.com/a.zip',
        userAgent: 'test-agent',
        cookies: [{ name: 'sid', value: 'abc' }],
      }),
    );
    expect(item.cancelled).toBe(true);
    expect(tracker.list()[0]).toMatchObject({
      handoffTaskId: 'task-1',
      savePath: '/center/a.zip',
      filename: 'a.zip',
    });
  });

  it('转交失败时恢复原生下载并发送接收/开始事件', async () => {
    const { session, emitDownload } = makeSession();
    const events: string[] = [];
    const tracker = installBrowserDownloadTracker(session, {
      handoff: {
        submit: jest.fn(async () => {
          throw new Error('engine down');
        }),
        resolve: jest.fn(() => null),
      },
      onEvent: (event) => events.push(event.type),
    });
    const item = new FakeDownloadItem('https://example.com/b.zip', 'b.zip', 10);
    emitDownload(item);
    await new Promise((resolveReady) => setImmediate(resolveReady));

    expect(item.resumed).toBe(true);
    expect(events).toEqual(['added', 'started']);
    expect(tracker.list()[0].handoffTaskId).toBeUndefined();
  });

  it('downloadWait 在转交任务完成后返回中心任务路径', async () => {
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session, {
      handoff: {
        submit: jest.fn(async () => ({
          taskId: 'task-2',
          savePath: '/center/b.zip',
          filename: 'b.zip',
        })),
        resolve: jest.fn(() => ({
          state: 'completed' as const,
          savePath: '/center/b.zip',
        })),
      },
    });
    const item = new FakeDownloadItem('https://example.com/b.zip', 'b.zip', 10);
    emitDownload(item);
    await new Promise((resolveReady) => setImmediate(resolveReady));
    const id = tracker.list()[0].id;

    await expect(tracker.wait(id, 1_000)).resolves.toMatchObject({
      record: { id, state: 'completed', savePath: '/center/b.zip' },
      timedOut: false,
    });
  });

  it('转交成功后预注册等待器收到终态结果而非超时', async () => {
    jest.useFakeTimers();
    let remoteState: {
      state: 'progressing' | 'completed';
      savePath?: string;
    } = { state: 'progressing' };
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session, {
      handoff: {
        submit: jest.fn(async () => ({
          taskId: 'task-w',
          savePath: '/center/w.zip',
        })),
        resolve: jest.fn(() => remoteState),
      },
    });
    // 预注册等待器（缺省绑定下一个开始的下载）
    const pending = tracker.wait(undefined, 10_000);
    const item = new FakeDownloadItem('https://example.com/w.zip', 'w.zip', 10);
    emitDownload(item);
    // 等待转交提交流程的微任务完成
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(0);
    // 远端进入终态后等待器应被唤醒而非超时
    remoteState = { state: 'completed', savePath: '/center/w.zip' };
    await jest.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toMatchObject({
      record: { state: 'completed', savePath: '/center/w.zip' },
      timedOut: false,
    });
    jest.useRealTimers();
  });

  it('本地取消后不被远端进行中状态覆盖', async () => {
    jest.useFakeTimers();
    let remoteState: {
      state: 'progressing' | 'completed';
      savePath?: string;
    } = { state: 'progressing' };
    const { session, emitDownload } = makeSession();
    const tracker = installBrowserDownloadTracker(session, {
      handoff: {
        submit: jest.fn(async () => ({
          taskId: 'task-c',
          savePath: '/center/c.zip',
        })),
        resolve: jest.fn(() => remoteState),
      },
    });
    const item = new FakeDownloadItem('https://example.com/c.zip', 'c.zip', 10);
    emitDownload(item);
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(0);
    const id = tracker.list()[0].id;
    expect(tracker.cancel(id)).toBe(true);
    // 远端仍是进行中，本地取消状态不被回弹覆盖
    expect(tracker.list()[0].state).toBe('cancelled');
    // 远端进入完成终态后如实回填
    remoteState = { state: 'completed', savePath: '/center/c.zip' };
    await jest.advanceTimersByTimeAsync(500);
    expect(tracker.get(id)).toMatchObject({
      state: 'completed',
      savePath: '/center/c.zip',
    });
    jest.useRealTimers();
  });

  it('转交提交使用下载项的 referrer', async () => {
    jest.useFakeTimers();
    const { session, emitDownload } = makeSession();
    const submit = jest.fn(async () => ({ taskId: 'task-r' }));
    installBrowserDownloadTracker(session, {
      handoff: {
        submit,
        resolve: jest.fn(() => ({ state: 'progressing' as const })),
      },
    });
    const item = new FakeDownloadItem('https://example.com/r.zip', 'r.zip', 10);
    emitDownload(item, 'https://example.com/page.html');
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(0);
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ referrer: 'https://example.com/page.html' }),
    );
    jest.useRealTimers();
  });
});
