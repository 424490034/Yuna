// info 记忆 bank worker 测试：整库读改写下沉线程与主线程回退等价
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { applyMemoryBankOpInline, createMemoryBankWorker } from '../memoryBankWorker';

describe('memoryBankWorker', () => {
  let root = '';
  let file = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-bank-'));
    file = path.join(root, 'mnemopi', 'bank.json');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('worker 内完成 save/read/count/search/listIds/findById', async () => {
    const worker = createMemoryBankWorker();
    try {
      expect(await worker.run({ kind: 'save', file, record: { id: 'a1', content: 'Hello World', ts: 1 } })).toBe(true);
      const records = await worker.run({ kind: 'read', file });
      expect(records).toHaveLength(1);
      expect(await worker.run({ kind: 'count', file })).toBe(1);
      const items = await worker.run({ kind: 'search', files: [file], query: 'hello', limit: 5 });
      expect(items[0]).toMatchObject({ id: 'a1', content: 'Hello World' });
      expect(await worker.run({ kind: 'listIds', file })).toEqual(['a1']);
      expect((await worker.run({ kind: 'findById', file, id: 'a1' }))?.content).toBe('Hello World');
      expect(await worker.run({ kind: 'listBanks', dir: path.dirname(file) })).toEqual(['bank']);
    } finally {
      await worker.dispose();
    }
  });

  it('同 id 重复保存幂等', async () => {
    const worker = createMemoryBankWorker();
    try {
      await worker.run({ kind: 'save', file, record: { id: 'dup', content: 'x', ts: 1 } });
      await worker.run({ kind: 'save', file, record: { id: 'dup', content: 'x', ts: 1 } });
      expect(await worker.run({ kind: 'count', file })).toBe(1);
    } finally {
      await worker.dispose();
    }
  });

  it('主线程回退实现与 worker 结果一致', () => {
    applyMemoryBankOpInline({ kind: 'save', file, record: { id: 'i1', content: 'inline', ts: 2 } });
    expect(applyMemoryBankOpInline({ kind: 'count', file })).toBe(1);
    expect(applyMemoryBankOpInline({ kind: 'bankOnlyCwd', file, cwd: 'C:/a' })).toBe(false);
    const items = applyMemoryBankOpInline({ kind: 'search', files: [file], query: 'inline', limit: 5 });
    expect(items[0]?.id).toBe('i1');
  });
});
