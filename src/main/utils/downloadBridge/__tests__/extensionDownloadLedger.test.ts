import { createRequire } from 'node:module';
import path from 'node:path';

/** 台账模块 */
interface LedgerModule {
  /** 创建台账 */
  createLedger: (
    api: object,
    options?: { ttlMs?: number; limit?: number },
  ) => {
    /** 记录地址 */
    mark: (url: string) => Promise<void>;
    /** 查询地址 */
    isMarked: (url: string) => Promise<boolean>;
    /** 归一化键 */
    normalizeKey: (url: string) => string;
  };
  /** 归一化键 */
  normalizeKey: (url: string) => string;
}

/** Node 侧 require */
const nodeRequire = createRequire(__filename);

/** 台账模块实例 */
const ledgerModule = nodeRequire(
  path.join(
    __dirname,
    '../../../../../resources/download-extension/shared/download-ledger.js',
  ),
) as LedgerModule;

/**
 * 创建内存浏览器存储
 * @returns 存储与数据
 */
const createStorage = () => {
  const data: Record<string, unknown> = {};
  return {
    data,
    local: {
      get: jest.fn(async () => data),
      set: jest.fn(async (patch: Record<string, unknown>) => {
        Object.assign(data, patch);
      }),
    },
  };
};

describe('浏览器下载台账', () => {
  // 记录后能命中，且忽略片段标识差异
  it('记录后同一地址命中', async () => {
    const storage = createStorage();
    const ledger = ledgerModule.createLedger({ storage });
    await ledger.mark('https://example.com/a.bin#frag');
    await expect(ledger.isMarked('https://example.com/a.bin')).resolves.toBe(
      true,
    );
    await expect(
      ledger.isMarked('https://example.com/other.bin'),
    ).resolves.toBe(false);
  });

  // 新实例读取同一存储，模拟浏览器重启
  it('跨实例读取持久台账', async () => {
    const storage = createStorage();
    await ledgerModule.createLedger({ storage }).mark('https://e.com/a.zip');
    const restarted = ledgerModule.createLedger({ storage });
    await expect(restarted.isMarked('https://e.com/a.zip')).resolves.toBe(true);
  });

  // 过期条目在读取消时清除
  it('过期条目自动失效', async () => {
    const storage = createStorage();
    const ledger = ledgerModule.createLedger({ storage, ttlMs: 5 });
    await ledger.mark('https://e.com/a.zip');
    const key = ledger.normalizeKey('https://e.com/a.zip');
    const persisted = storage.data
      .browserHandledDownloads as Record<string, number>;
    persisted[key] = Date.now() - 1;
    const reloaded = ledgerModule.createLedger({ storage, ttlMs: 5 });
    await expect(reloaded.isMarked('https://e.com/a.zip')).resolves.toBe(false);
  });
});
