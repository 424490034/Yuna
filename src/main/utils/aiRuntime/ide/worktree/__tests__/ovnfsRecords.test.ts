/**
 * OVNFS 检出记录读写测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readOvnfsRecords, writeOvnfsRecord, type OvnfsRecord } from '../ovnfsRecords';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 构造一条合法记录 */
function makeRecord(root: string, source: string): OvnfsRecord {
  return {
    command: 'in-process',
    checkout: 'wt-fix-1',
    created: '2026-11-22T00:00:00.000Z',
    root,
    source,
  };
}

describe('ovnfsRecords', () => {
  it('写入后可读回且字段完整', async () => {
    const base = await tempDir('ovnfs-rec-');
    const recordsDir = path.join(base, 'records');
    const root = path.join(base, 'checkout');
    const source = path.join(base, 'source');
    try {
      await fs.mkdir(root, { recursive: true });
      await fs.mkdir(source, { recursive: true });
      await writeOvnfsRecord(makeRecord(root, source), { recordsDir });
      const records = await readOvnfsRecords({ recordsDir });
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        command: 'in-process',
        checkout: 'wt-fix-1',
        created: '2026-11-22T00:00:00.000Z',
        root,
        source,
        removed: false,
      });
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('同身份重复写入保持单条记录并更新移除标记', async () => {
    const base = await tempDir('ovnfs-rec-overwrite-');
    const recordsDir = path.join(base, 'records');
    const root = path.join(base, 'checkout');
    const source = path.join(base, 'source');
    try {
      await fs.mkdir(root, { recursive: true });
      await fs.mkdir(source, { recursive: true });
      const record = makeRecord(root, source);
      await writeOvnfsRecord(record, { recordsDir });
      await writeOvnfsRecord({ ...record, removed: true }, { recordsDir });
      const records = await readOvnfsRecords({ recordsDir });
      expect(records).toHaveLength(1);
      expect(records[0].removed).toBe(true);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('记录目录不存在时返回空列表', async () => {
    const base = await tempDir('ovnfs-rec-empty-');
    try {
      const records = await readOvnfsRecords({ recordsDir: path.join(base, 'absent') });
      expect(records).toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('非法 JSON 记录抛出而不是静默跳过', async () => {
    const base = await tempDir('ovnfs-rec-bad-json-');
    const recordsDir = path.join(base, 'records');
    try {
      await fs.mkdir(recordsDir, { recursive: true });
      await fs.writeFile(path.join(recordsDir, 'bad.json'), '{not json', 'utf8');
      await expect(readOvnfsRecords({ recordsDir })).rejects.toThrow('JSON');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('记录路径必须为绝对路径', async () => {
    const base = await tempDir('ovnfs-rec-relative-');
    const recordsDir = path.join(base, 'records');
    try {
      await fs.mkdir(recordsDir, { recursive: true });
      await fs.writeFile(
        path.join(recordsDir, 'relative.json'),
        JSON.stringify({
          command: 'in-process',
          checkout: 'x',
          created: 'now',
          root: 'relative/root',
          source: 'relative/source',
        }),
        'utf8',
      );
      await expect(readOvnfsRecords({ recordsDir })).rejects.toThrow('非法');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
