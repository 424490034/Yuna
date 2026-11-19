/**
 * rg 每文件命中预算：单个热点文件不得挤占其它文件的命中，
 * 预算按「上限 +1」下发用于探测是否发生截断。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runRgSearch, type RgSearchMatch } from '../searchRgCore';

/** 建临时工作区（真实路径，避免 Windows 短路径干扰） */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'rg-per-file-'));
}

/** 写文本文件（自动建父目录） */
function writeText(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf-8');
}

/** 统计指定文件的命中条数 */
function countFileHits(matches: readonly RgSearchMatch[], root: string, rel: string): number {
  return matches.filter((m) => path.relative(root, m.filePath).replace(/\\/g, '/') === rel).length;
}

describe('rg 每文件命中预算', () => {
  let root = '';

  beforeAll(() => {
    root = makeWorkspace();
    // info 热点文件：30 行命中
    writeText(root, 'hot.txt', Array.from({ length: 30 }, (_, i) => `needle ${i}`).join('\n'));
    // info 冷门文件：1 行命中
    writeText(root, 'cold.txt', 'needle cold');
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('热点文件按预算截断，其它文件仍然返回命中', async () => {
    const result = await runRgSearch({
      directory: root,
      query: 'needle',
      maxCountPerFile: 11,
      maxResults: 200,
    });
    expect(result.error).toBeUndefined();
    expect(countFileHits(result.matches, root, 'hot.txt')).toBe(11);
    expect(countFileHits(result.matches, root, 'cold.txt')).toBe(1);
  });
});
