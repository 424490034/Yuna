/**
 * RAG 服务测试：扫描文件夹、建索引、检索与移除。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listRagFiles, RagService } from '../ragService';

// 假嵌入器：含 alpha 的文本 [1,0]，否则 [0,1]
function fakeEmbedder() {
  return {
    name: () => 'embed-model',
    embed: async (texts: string[]) =>
      texts.map((text) => Float32Array.from(text.includes('alpha') ? [1, 0] : [0, 1])),
    dispose: () => undefined,
  };
}

describe('ragService', () => {
  it('列出文件、建索引、检索并移除', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rag-service-'));
    try {
      const docs = path.join(root, 'docs');
      const dataDir = path.join(root, 'data');
      await fs.promises.mkdir(path.join(docs, 'sub'), { recursive: true });
      await fs.promises.mkdir(path.join(docs, 'node_modules'), { recursive: true });
      await fs.promises.writeFile(path.join(docs, 'a.md'), '# Alpha\n\nalpha content here');
      await fs.promises.writeFile(path.join(docs, 'sub', 'b.txt'), 'beta content');
      await fs.promises.writeFile(path.join(docs, 'node_modules', 'skip.md'), 'skip');
      await fs.promises.writeFile(path.join(docs, '.hidden.md'), 'hidden');
      expect(await listRagFiles(docs)).toEqual(['a.md', 'sub/b.txt']);
      const onChange = jest.fn();
      const service = new RagService({ dataDir, embedder: fakeEmbedder(), onChange });
      await service.init();
      const added = await service.add(docs);
      expect(added.ok).toBe(true);
      await service.idle();
      const folder = service.list()[0];
      expect(folder.files).toBe(2);
      expect(folder.state).toBe('idle');
      expect(folder.model).toBe('embed-model');
      expect(folder.chunks).toBeGreaterThanOrEqual(2);
      const hits = await service.search([folder.id], 'alpha', 2);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0].file).toBe('a.md');
      expect(hits[0].folder).toBe('docs');
      expect(await service.add(docs)).toMatchObject({ ok: false });
      await service.remove(folder.id);
      expect(service.list()).toEqual([]);
      expect(onChange).toHaveBeenCalled();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
