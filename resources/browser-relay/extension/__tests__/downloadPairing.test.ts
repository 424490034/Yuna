/**
 * @jest-environment node
 */
// info 下载配对：页面上报的 guid 与浏览器下载项按地址配对，按 guid/文件名等待并返回保存路径

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 下载记录 */
interface DownloadRecord {
  guid: string;
  downloadId: number;
  tabId?: number;
  url: string;
  savePath: string;
  filename: string;
  state: string;
}

/** 下载配对器接口 */
interface DownloadPairing {
  report(input: { guid: string; tabId: number; url: string; suggestedFilename?: string }): void;
  created(item: Record<string, unknown>): DownloadRecord;
  changed(item: Record<string, unknown>): DownloadRecord | null;
  wait(query: { guid?: string; url?: string; filename?: string; timeoutMs?: number }): Promise<DownloadRecord>;
  tabIdForGuid(guid: string): number | undefined;
}

/** 配对器工厂 */
interface DownloadPairingModule {
  createDownloadPairing(options: Record<string, unknown>): DownloadPairing;
}

/** 在隔离上下文加载 download-pairing.js */
function loadDownloadPairing(): DownloadPairingModule {
  const file = path.join(__dirname, '..', 'download-pairing.js');
  const code = readFileSync(file, 'utf8');
  const context: Record<string, unknown> = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    Map,
    Date,
    Number,
    Promise,
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { downloadPairing: DownloadPairingModule };
  return relay.downloadPairing;
}

/** 构造浏览器下载项 */
function downloadItem(id: number, url: string, filename: string): Record<string, unknown> {
  return {
    id,
    url,
    finalUrl: url,
    filename,
    mime: 'application/pdf',
    totalBytes: 10,
    fileSize: 10,
    bytesReceived: 10,
    state: 'in_progress',
    danger: 'safe',
    startTime: new Date().toISOString(),
  };
}

describe('browser-relay 下载配对', () => {
  it('按地址把下载项配对到最早上报的标签', () => {
    const module = loadDownloadPairing();
    const pairing = module.createDownloadPairing({ now: () => 1000 });
    pairing.report({ guid: 'g-1', tabId: 7, url: 'https://site.test/file.pdf' });
    const record = pairing.created(downloadItem(1, 'https://site.test/file.pdf', 'C:\\dl\\file.pdf'));
    expect(record.tabId).toBe(7);
    expect(record.guid).toBe('g-1');
    expect(record.filename).toBe('file.pdf');
    expect(record.savePath).toBe('C:\\dl\\file.pdf');
  });

  it('重复 guid 的上报只保留一次', () => {
    const module = loadDownloadPairing();
    const pairing = module.createDownloadPairing({ now: () => 1000 });
    pairing.report({ guid: 'g-1', tabId: 7, url: 'https://site.test/a.pdf' });
    pairing.report({ guid: 'g-1', tabId: 7, url: 'https://site.test/a.pdf' });
    const first = pairing.created(downloadItem(1, 'https://site.test/a.pdf', 'C:\\dl\\a.pdf'));
    const second = pairing.created(downloadItem(2, 'https://site.test/a.pdf', 'C:\\dl\\a2.pdf'));
    expect(first.tabId).toBe(7);
    expect(second.tabId).toBeUndefined();
  });

  it('超过配对有效期的上报不再认领下载项', () => {
    const module = loadDownloadPairing();
    let now = 1000;
    const pairing = module.createDownloadPairing({ now: () => now, pairingMs: 5000 });
    pairing.report({ guid: 'g-1', tabId: 7, url: 'https://site.test/a.pdf' });
    now += 6000;
    const record = pairing.created(downloadItem(1, 'https://site.test/a.pdf', 'C:\\dl\\a.pdf'));
    expect(record.tabId).toBeUndefined();
  });

  it('按 guid 等待下载项并返回保存路径与状态', async () => {
    const module = loadDownloadPairing();
    const pairing = module.createDownloadPairing({ now: () => 1000 });
    pairing.report({ guid: 'g-1', tabId: 7, url: 'https://site.test/a.pdf' });
    const pending = pairing.wait({ guid: 'g-1' });
    setTimeout(() => {
      pairing.created(downloadItem(1, 'https://site.test/a.pdf', 'C:\\dl\\a.pdf'));
    }, 10);
    const record = await pending;
    expect(record.savePath).toBe('C:\\dl\\a.pdf');
    expect(record.state).toBe('in_progress');
    expect(record.tabId).toBe(7);
  });

  it('按上报的建议文件名等待下载项', async () => {
    const module = loadDownloadPairing();
    const pairing = module.createDownloadPairing({ now: () => 1000 });
    pairing.report({
      guid: 'g-1',
      tabId: 7,
      url: 'https://site.test/download',
      suggestedFilename: 'report.pdf',
    });
    const pending = pairing.wait({ filename: 'report.pdf' });
    setTimeout(() => {
      pairing.created(downloadItem(1, 'https://site.test/download', 'C:\\dl\\report.pdf'));
    }, 10);
    const record = await pending;
    expect(record.filename).toBe('report.pdf');
  });

  it('下载状态变化会更新记录的保存路径与状态', () => {
    const module = loadDownloadPairing();
    const pairing = module.createDownloadPairing({ now: () => 1000 });
    pairing.report({ guid: 'g-1', tabId: 7, url: 'https://site.test/a.pdf' });
    pairing.created(downloadItem(1, 'https://site.test/a.pdf', 'C:\\dl\\a.pdf'));
    const updated = pairing.changed({
      ...downloadItem(1, 'https://site.test/a.pdf', 'C:\\dl\\a-final.pdf'),
      state: 'complete',
    });
    expect(updated?.filename).toBe('a-final.pdf');
    expect(updated?.state).toBe('complete');
  });

  it('上报后可通过 guid 读取发起标签', () => {
    const module = loadDownloadPairing();
    const pairing = module.createDownloadPairing({ now: () => 1000 });
    pairing.report({ guid: 'g-1', tabId: 9, url: 'https://site.test/a.pdf' });
    expect(pairing.tabIdForGuid('g-1')).toBe(9);
    expect(pairing.tabIdForGuid('missing')).toBeUndefined();
  });
});
