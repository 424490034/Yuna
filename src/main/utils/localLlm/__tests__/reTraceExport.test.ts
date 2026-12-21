/**
 * RE 轨迹导出测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportReTraces } from '../reTraceExport';
import { ReSessionStore } from '../reSessionStore';

describe('exportReTraces', () => {
  it('把全部会话写入 JSONL', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 're-export-'));
    try {
      const store = new ReSessionStore(root);
      const session = await store.create('分析程序', 'model-a');
      await store.save({
        ...session,
        messages: [
          { role: 'user', content: 'hi', createdAt: 1 },
          { role: 'assistant', content: 'hello', model: 'model-a', createdAt: 2 },
        ],
      });
      const result = await exportReTraces(root, store);
      expect(result.count).toBe(1);
      expect(result.path).toContain(path.join('exports', 're-traces-'));
      const lines = (await fs.promises.readFile(result.path, 'utf8')).trim().split('\n');
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0])).toMatchObject({ id: session.id, title: '分析程序' });
      // 再次导出不会覆盖旧文件
      const second = await exportReTraces(root, store);
      expect(second.path).not.toBe(result.path);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
