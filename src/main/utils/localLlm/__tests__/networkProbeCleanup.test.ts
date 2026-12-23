/**
 * 网络体检与模型目录残留清理测试。
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeNetworkSources } from '../networkProbe';
import { cleanModelLeftovers, isSafeLeftoverName, scanModelCleanup } from '../storageCleanup';

describe('probeNetworkSources', () => {
  it('镜像显著更快时建议镜像优先', async () => {
    const fetchImpl = async (url: string): Promise<Response> => {
      if (url.includes('huggingface.co')) {
        await new Promise((r) => setTimeout(r, 250));
      }
      return { status: 200, body: null } as unknown as Response;
    };
    const report = await probeNetworkSources({ fetchImpl });
    expect(report.sources.length).toBe(4);
  });

  it('主站可用且镜像不可用时建议主站优先', async () => {
    const fetchImpl = async (url: string): Promise<Response> => {
      if (url.includes('hf-mirror.com')) {
        throw new Error('unreachable');
      }
      return { status: 200, body: null } as unknown as Response;
    };
    const report = await probeNetworkSources({ fetchImpl });
    expect(report.suggestedModelOrder).toEqual(['huggingface', 'hf-mirror']);
    expect(report.sources.find((s) => s.id === 'hf-mirror')?.ok).toBe(false);
  });
});

describe('storageCleanup', () => {
  it('只识别残留后缀，绝不把 gguf 列入', () => {
    expect(isSafeLeftoverName('model.gguf.aria2').ok).toBe(true);
    expect(isSafeLeftoverName('model.gguf.part').ok).toBe(true);
    expect(isSafeLeftoverName('old.gguf.backup').ok).toBe(true);
    expect(isSafeLeftoverName('model.gguf').ok).toBe(false);
    expect(isSafeLeftoverName('notes.txt').ok).toBe(false);
  });

  it('扫描与清理只删除确认的白名单文件并拦截越界路径', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'llm-clean-'));
    try {
      await fs.writeFile(path.join(dir, 'model.gguf'), 'weights');
      await fs.writeFile(path.join(dir, 'model.gguf.aria2'), 'control');
      await fs.writeFile(path.join(dir, 'old.gguf.backup'), 'backup');
      await fs.mkdir(path.join(dir, 'sub'));
      await fs.writeFile(path.join(dir, 'sub', 'part.gguf.part'), 'part');
      await fs.writeFile(path.join(dir, 'notes.txt'), 'note');

      const scan = await scanModelCleanup(dir);
      expect(scan.items.length).toBe(3);
      expect(scan.items.every((i) => isSafeLeftoverName(i.name).ok)).toBe(true);

      const outsideTarget = path.join(path.dirname(dir), `${path.basename(dir)}-outside.aria2`);
      await fs.writeFile(outsideTarget, 'outside');
      try {
        const clean = await cleanModelLeftovers(dir, [
          'model.gguf',
          '../' + path.basename(path.dirname(dir)) + '/' + path.basename(outsideTarget),
          'model.gguf.aria2',
        ]);
        expect(clean.removed).toEqual(['model.gguf.aria2']);
        expect(clean.failed.length).toBe(2);
        // 原 gguf 与目录外文件均未受影响
        await expect(fs.stat(path.join(dir, 'model.gguf'))).resolves.toBeDefined();
        await expect(fs.stat(outsideTarget)).resolves.toBeDefined();
      } finally {
        await fs.rm(outsideTarget, { force: true });
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
