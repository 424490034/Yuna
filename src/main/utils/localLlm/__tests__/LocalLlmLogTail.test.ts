/**
 * 模块日志尾部读取测试：选择最新日志、限制行数、无日志与目录缺失时静默返回 null。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readLatestLocalLlmLogTail } from '../LocalLlmLogTail';

describe('readLatestLocalLlmLogTail', () => {
  it('读取最近修改的 .log 文件尾部并限制行数', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-log-'));
    try {
      await fs.promises.writeFile(path.join(dir, 'older.log'), 'old-1\nold-2\n');
      const newer = path.join(dir, 'llama-server-inst-1.log');
      await fs.promises.writeFile(newer, 'line-1\nline-2\nline-3\nline-4\n');
      const olderDate = new Date(Date.now() - 60_000);
      await fs.promises.utimes(path.join(dir, 'older.log'), olderDate, olderDate);
      const tail = await readLatestLocalLlmLogTail(dir, 2);
      expect(tail).toEqual({
        file: 'llama-server-inst-1.log',
        lines: ['line-3', 'line-4'],
      });
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });

  it('没有日志或目录不存在时返回 null', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-log-'));
    try {
      await expect(readLatestLocalLlmLogTail(dir)).resolves.toBeNull();
      await expect(readLatestLocalLlmLogTail(path.join(dir, 'missing'))).resolves.toBeNull();
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });
});
