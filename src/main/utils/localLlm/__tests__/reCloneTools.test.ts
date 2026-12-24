/**
 * 克隆文件工具测试：输出目录内写读、追加、越界拒绝与目标目录读取。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cloneToolDefs, runCloneTool } from '../reCloneTools';

describe('reCloneTools', () => {
  it('定义两个克隆专属工具', () => {
    const defs = cloneToolDefs();
    expect(defs.map((d) => d.name)).toEqual(['write_file', 'read_file']);
    expect(defs.every((d) => d.serverId === 'builtin-clone')).toBe(true);
  });

  it('写读文件、追加并拒绝越界路径', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'clone-tools-'));
    try {
      const out = path.join(root, 'out');
      const target = path.join(root, 'target');
      await fs.promises.mkdir(target, { recursive: true });
      await fs.promises.writeFile(path.join(target, 'orig.c'), 'int main() { return 1; }\n');
      const scope = { outputDir: out, target: path.join(target, 'orig.c') };
      const wrote = await runCloneTool('write_file', { path: 'src/parser.c', content: 'line1\nline2' }, scope);
      expect(wrote.isError).toBe(false);
      expect(await fs.promises.readFile(path.join(out, 'src', 'parser.c'), 'utf8')).toBe('line1\nline2');
      const appended = await runCloneTool(
        'write_file',
        { path: 'src/parser.c', content: '\nline3', append: true },
        scope,
      );
      expect(appended.isError).toBe(false);
      const read = await runCloneTool('read_file', { path: 'src/parser.c', offset: 2, limit: 2 }, scope);
      expect(read.text).toContain('line2');
      expect(read.text).toContain('line3');
      expect(read.text).not.toContain('line1');
      const escape = await runCloneTool('write_file', { path: '../evil.txt', content: 'x' }, scope);
      expect(escape.isError).toBe(true);
      const outside = await runCloneTool('read_file', { path: path.join(root, 'secret.txt') }, scope);
      expect(outside.isError).toBe(true);
      const orig = await runCloneTool('read_file', { path: path.join(target, 'orig.c') }, scope);
      expect(orig.isError).toBe(false);
      expect(orig.text).toContain('int main');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
