// info 本地模型下载基类：手动重置行为测试
// info 覆盖：中断在途下载、清理文件、复位进度并广播未下载态
jest.mock('electron', () => ({
  app: { getPath: () => `${process.env.TEMP ?? process.env.TMPDIR ?? '/tmp'}/yuan-platform-reset-test` },
  BrowserWindow: { getAllWindows: () => [] },
}));

import {
  LocalModelDownloadService,
  type LocalModelKind,
} from '../LocalModelDownloadService';

// info 测试用下载服务：可控在途下载与文件清理
class FakeDownloadService extends LocalModelDownloadService {
  protected readonly kind: LocalModelKind = 'embedding';
  // 是否已就绪
  private ready = false;
  // 移除调用次数
  removeCalls = 0;
  // 清理后回调
  onCleanup: (() => void) | null = null;

  protected isReady(): boolean {
    return this.ready;
  }

  protected async performDownload(signal: AbortSignal): Promise<void> {
    // info 模拟长下载：等待直到被中止
    await new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('download cancelled')), { once: true });
    });
  }

  async remove(): Promise<{ removed: boolean }> {
    this.removeCalls += 1;
    this.ready = false;
    this.onCleanup?.();
    return { removed: true };
  }

  /** 标记就绪（测试辅助） */
  markReady(): void {
    this.ready = true;
  }
}

describe('LocalModelDownloadService.reset', () => {
  it('中断在途下载并清理残留，回到未下载态', async () => {
    const service = new FakeDownloadService();
    // info 先启动一次下载（保持挂起）
    const downloading = service.download().catch(() => undefined);
    expect(service.getStatus()).toBe('downloading');

    await service.reset();

    expect(service.removeCalls).toBe(1);
    expect(service.getStatus()).toBe('not_downloaded');
    expect(service.getProgress()).toBe(0);
    // info 在途下载的 Promise 已结算
    await downloading;
  });

  it('未下载状态下重置也执行清理且不抛错', async () => {
    const service = new FakeDownloadService();
    await expect(service.reset()).resolves.toEqual({ removed: true });
    expect(service.removeCalls).toBe(1);
    expect(service.getStatus()).toBe('not_downloaded');
  });

  it('重置后可重新进入下载态', async () => {
    const service = new FakeDownloadService();
    service.markReady();
    expect(service.getStatus()).toBe('ready');
    await service.reset();
    expect(service.getStatus()).toBe('not_downloaded');
    // info 再次下载可正常进入 downloading（随后重置清理）
    void service.download().catch(() => undefined);
    expect(service.getStatus()).toBe('downloading');
    await service.reset();
    expect(service.getStatus()).toBe('not_downloaded');
  });
});
