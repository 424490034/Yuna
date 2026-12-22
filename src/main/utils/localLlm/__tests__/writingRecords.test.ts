/**
 * 写作训练记录测试：追加、概况、截断上限、导出与清空。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WritingRecords } from '../writingRecords';

describe('writingRecords', () => {
  it('追加与概况、导出 JSONL、清空', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wr-records-'));
    try {
      const records = new WritingRecords(path.join(root, 'records.json'), () => 1700000000000);
      await records.append({
        at: 1,
        projectId: 'p1',
        sceneId: 's1',
        kind: 'draft',
        modelId: 'm1',
        system: 'sys',
        user: 'usr',
        text: 'out',
        ms: 10,
      });
      await records.append({
        at: 2,
        projectId: 'p1',
        sceneId: 's2',
        kind: 'continue',
        modelId: 'm1',
        system: 'sys',
        user: 'x'.repeat(300_000),
        text: 'o',
        ms: 5,
      });
      const info = await records.info();
      expect(info.count).toBe(2);
      expect(info.lastAt).toBe(2);
      const all = await records.all();
      expect(all[1].user.length).toBeLessThanOrEqual(200_001);
      const exported = await records.exportTo(path.join(root, 'export'));
      expect(exported.count).toBe(2);
      const text = await fs.promises.readFile(exported.file, 'utf8');
      expect(text.split('\n').filter(Boolean)).toHaveLength(2);
      expect(() => JSON.parse(text.split('\n')[0])).not.toThrow();
      await records.clear();
      expect((await records.info()).count).toBe(0);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('请求流水按行追加并可读取概况', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wr-journal-'));
    try {
      const records = new WritingRecords(path.join(root, 'records.json'), () => 5);
      await records.appendJournal({ kind: 'draft', modelId: 'm1', ok: true, chars: 100, ms: 20 });
      await records.appendJournal({
        kind: 'continue',
        modelId: 'm1',
        ok: false,
        chars: 0,
        ms: 3,
        error: 'engine down',
      });
      const info = await records.journalInfo();
      expect(info.lines).toBe(2);
      const text = await fs.promises.readFile(info.file, 'utf8');
      expect(text).toContain('\tok\t');
      expect(text).toContain('\tfail\t');
      expect(text).toContain('engine down');
      // 清空记录不影响流水
      await records.clear();
      expect((await records.journalInfo()).lines).toBe(2);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
