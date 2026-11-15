import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assembleSegments } from '../segmentAssembler';

/** 临时目录 */
let tempDir = '';

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-segment-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/**
 * 写入分片文件
 * @param name 文件名
 * @param content 内容
 * @returns 路径
 */
const writePart = (name: string, content: string): string => {
  const filePath = path.join(tempDir, name);
  fs.writeFileSync(filePath, content);
  return filePath;
};

describe('分片组装', () => {
  it('按初始化分片与分段顺序拼接', async () => {
    const initPath = writePart('init.mp4', 'INIT');
    const first = writePart('000001.ts', 'AAA');
    const second = writePart('000002.ts', 'BBB');
    const outputPath = path.join(tempDir, 'video.ts');
    await assembleSegments({ outputPath, initPath, partPaths: [first, second] });
    expect(fs.readFileSync(outputPath, 'utf8')).toBe('INITAAABBB');
  });

  it('中间分片缺失时删除不完整输出', async () => {
    const outputPath = path.join(tempDir, 'broken.ts');
    const missing = path.join(tempDir, 'missing.ts');
    await expect(
      assembleSegments({ outputPath, partPaths: [missing] }),
    ).rejects.toBeTruthy();
    expect(fs.existsSync(outputPath)).toBe(false);
  });
});
