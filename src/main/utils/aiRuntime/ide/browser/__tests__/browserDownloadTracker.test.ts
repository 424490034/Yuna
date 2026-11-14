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

  setSavePath(next: string): void {
    this.savePath = next;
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
  emitDownload: (item: FakeDownloadItem) => void;
} {
  const listeners: Listener[] = [];
  const session = {
    on: (event: string, listener: Listener) => {
      if (event === 'will-download') {
        listeners.push(listener);
      }
    },
  };
  return {
    session: session as unknown as Session,
    emitDownload: (item) => {
      for (const listener of listeners) {
        listener({}, item);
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
});
