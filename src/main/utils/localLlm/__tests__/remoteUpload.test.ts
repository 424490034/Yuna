/**
 * 上传流程测试：脚本构造、输入校验与流式发送。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { uploadInputs, uploadReceiveScript } from '../remoteUpload';
import type { ScriptRunner } from '../remoteSsh';

describe('remoteUpload', () => {
  it('接收脚本使用 part + 原子改名并报告字节数', () => {
    const script = uploadReceiveScript('mistral', 'model.gguf');
    expect(script).toContain('mkdir -p $HOME/models/mistral');
    expect(script).toContain('cat > $HOME/models/mistral/model.gguf.part');
    expect(script).toContain('mv -f');
    expect(script).toContain('UPLOADED');
    expect(() => uploadReceiveScript('bad folder', 'a.gguf')).toThrow(/folder name/);
    expect(() => uploadReceiveScript('ok', '../evil')).toThrow(/file name/);
  });

  it('构造上传输入：本地文件校验与流', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'up-'));
    try {
      const file = path.join(root, 'weights.gguf');
      await fs.promises.writeFile(file, 'abc123');
      const inputs = await uploadInputs(file, 'mistral');
      expect(inputs.size).toBe(6);
      expect(inputs.remotePath).toBe('~/models/mistral/weights.gguf');
      const chunks: number[] = [];
      const stdin = inputs.stdin as { pipe: (d: { write: (c: Uint8Array) => unknown }) => unknown };
      stdin.pipe({
        write: (c: Uint8Array) => {
          chunks.push(c.length);
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(chunks.reduce((a, b) => a + b, 0)).toBe(6);
      await expect(uploadInputs(path.join(root, 'missing.gguf'), 'mistral')).rejects.toThrow(
        /not found/,
      );
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('uploadFile 走 runner 并解析结果', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'up2-'));
    try {
      const file = path.join(root, 'm.gguf');
      await fs.promises.writeFile(file, 'data');
      const run = jest.fn(async () => ({ code: 0, stdout: 'UPLOADED 4\n', stderr: '' }));
      const runner = { run } as unknown as ScriptRunner;
      // 动态导入避免顶部 import 遗漏
      const mod = await import('../remoteUpload');
      const out = await mod.uploadFile(runner, 5, file, { folder: 'up' });
      expect(out).toEqual({ remotePath: '~/models/up/m.gguf', bytes: 4 });
      expect(run).toHaveBeenCalled();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
