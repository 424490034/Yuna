/**
 * 本地模型文件夹导入测试。
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importModelFolder, previewModelImport } from '../modelImporter';

describe('modelImporter', () => {
  it('预览与硬链接/复制导入外部 GGUF，跳过同名同大小且不修改源文件', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'llm-import-'));
    try {
      const srcDir = path.join(base, 'external-model');
      const modelsDir = path.join(base, 'models');
      await fs.mkdir(srcDir);
      await fs.mkdir(modelsDir);
      await fs.writeFile(path.join(srcDir, 'a.gguf'), '12345678');
      await fs.writeFile(path.join(srcDir, 'notes.txt'), 'ignore');

      const preview = await previewModelImport(srcDir, modelsDir);
      expect(preview.files.map((f) => f.name)).toEqual(['a.gguf']);
      expect(preview.totalBytes).toBe(8);

      const applied = await importModelFolder(srcDir, modelsDir, 'copy');
      expect(applied.imported).toEqual(['a.gguf']);
      expect(applied.skipped).toEqual([]);
      const dstContent = await fs.readFile(path.join(preview.targetDir, 'a.gguf'), 'utf8');
      const srcContent = await fs.readFile(path.join(srcDir, 'a.gguf'), 'utf8');
      expect(dstContent).toBe(srcContent);
      expect(dstContent).toBe('12345678');
      // 导入目录下无临时残留
      const entries = await fs.readdir(preview.targetDir);
      expect(entries).toEqual(['a.gguf']);

      // 再次导入同大小文件跳过
      const again = await importModelFolder(srcDir, modelsDir, 'hardlink');
      expect(again.skipped).toEqual(['a.gguf']);
      expect(again.imported).toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });

  it('拒绝空 gguf 目录、非绝对路径与已在库内的目录', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'llm-import-err-'));
    try {
      const emptyDir = path.join(base, 'empty');
      await fs.mkdir(emptyDir);
      const modelsDir = path.join(base, 'models');
      await fs.mkdir(modelsDir);
      await expect(previewModelImport(emptyDir, modelsDir)).rejects.toThrow('no_gguf_files');
      await expect(previewModelImport('relative/path', modelsDir)).rejects.toThrow('source_dir_invalid');
      await expect(previewModelImport(emptyDir, base)).rejects.toThrow('already_in_library');
      await expect(previewModelImport(base, null)).rejects.toThrow('models_dir_unavailable');
    } finally {
      await fs.rm(base, { recursive: true, force: true });
    }
  });
});
