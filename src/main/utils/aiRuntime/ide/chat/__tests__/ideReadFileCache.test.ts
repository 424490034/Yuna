// info ideReadFileCache 单测：仅保留“已读当前版本”登记与失效语义（正文缓存已移除）

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  hasSeenCurrentVersion,
  hasSeenFile,
  markFileSeen,
  readIdeReadFileCacheStats,
} from '../ideReadFileCache';

/** 创建临时文本文件并返回绝对路径 */
function makeTempFile(content: string): string {
  const abs = path.join(
    os.tmpdir(),
    `ide-seen-cache-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`,
  );
  fsSync.writeFileSync(abs, content);
  return abs;
}

/** 读取文件指纹（mtimeMs + size） */
function statOf(abs: string): { mtimeMs: number; size: number } {
  const stat = fsSync.statSync(abs);
  return { mtimeMs: stat.mtimeMs, size: stat.size };
}

describe('ideReadFileCache · seen 登记', () => {
  it('read 成功后登记为已读当前版本', () => {
    const abs = makeTempFile('seen me');
    const stat = statOf(abs);
    markFileSeen(abs, stat);
    expect(hasSeenFile(abs)).toBe(true);
    expect(hasSeenCurrentVersion(abs, stat)).toBe(true);
    fsSync.unlinkSync(abs);
  });

  it('未登记文件判定为未读', () => {
    const abs = makeTempFile('never read');
    expect(hasSeenCurrentVersion(abs, statOf(abs))).toBe(false);
    fsSync.unlinkSync(abs);
  });

  it('文件内容变化后已读版本过期', () => {
    const abs = makeTempFile('v1');
    const oldStat = statOf(abs);
    markFileSeen(abs, oldStat);
    fsSync.writeFileSync(abs, 'v2 with different size', 'utf-8');
    expect(hasSeenCurrentVersion(abs, statOf(abs))).toBe(false);
    fsSync.unlinkSync(abs);
  });

  it('写工具写成功后登记，模型知道自己写入了什么', () => {
    const abs = makeTempFile('written');
    const stat = statOf(abs);
    markFileSeen(abs, stat);
    expect(hasSeenCurrentVersion(abs, stat)).toBe(true);
    fsSync.unlinkSync(abs);
  });

  it('markFileSeen 更新旧版本指纹为最新，连续编辑无需重读', () => {
    const abs = makeTempFile('v1');
    markFileSeen(abs, statOf(abs));
    fsSync.writeFileSync(abs, 'v2 content', 'utf-8');
    const newStat = statOf(abs);
    markFileSeen(abs, newStat);
    expect(hasSeenCurrentVersion(abs, newStat)).toBe(true);
    fsSync.unlinkSync(abs);
  });

  it('正文缓存已移除，统计恒为零值', () => {
    expect(readIdeReadFileCacheStats()).toEqual({
      hit: 0,
      miss: 0,
      evict: 0,
      invalidate: 0,
      skip: 0,
      entries: 0,
      bytes: 0,
    });
  });
});
