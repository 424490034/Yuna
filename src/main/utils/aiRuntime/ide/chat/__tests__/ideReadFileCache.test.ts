// info read_file 指纹缓存单测：回源写入 / 指纹命中不碰盘 / 变更回源 / 主动失效 / LRU 淘汰
import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  hasSeenCurrentVersion,
  invalidateCachedFileText,
  markFileSeen,
  readFileTextWithFingerprintCache,
} from '../ideReadFileCache';

/** 创建临时文本文件并返回绝对路径 */
function makeTempFile(content: string): string {
  const abs = path.join(
    os.tmpdir(),
    `ide-read-cache-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`,
  );
  fsSync.writeFileSync(abs, content, 'utf-8');
  return abs;
}

/** 获取文件指纹（mtimeMs + size） */
function statOf(abs: string): { mtimeMs: number; size: number } {
  const stat = fsSync.statSync(abs);
  return { mtimeMs: stat.mtimeMs, size: stat.size };
}

describe('readFileTextWithFingerprintCache', () => {
  it('首次读取回源并返回正确内容', () => {
    const abs = makeTempFile('hello cache');
    const result = readFileTextWithFingerprintCache(abs, statOf(abs));
    expect(result.text).toBe('hello cache');
    fsSync.unlinkSync(abs);
  });

  it('指纹命中复用缓存（文件删除后同 stat 仍返回内容，证明命中路径不碰盘）', () => {
    const abs = makeTempFile('cached body');
    const stat = statOf(abs);
    readFileTextWithFingerprintCache(abs, stat);
    // info 删除磁盘文件后用相同指纹再读：命中缓存则不触发回源
    fsSync.unlinkSync(abs);
    const result = readFileTextWithFingerprintCache(abs, stat);
    expect(result.text).toBe('cached body');
  });

  it('缓存命中路径同样登记 seen（防 seen 漂移后重读仍被编辑门拒绝的循环）', () => {
    const abs = makeTempFile('seen via cache hit');
    const stat = statOf(abs);
    // info 首次读取：回源 + seen 登记
    readFileTextWithFingerprintCache(abs, stat);
    // info 伪造 seen 漂移（模拟 seen 表异常挤出重插错值）：当前版本视为未读
    markFileSeen(abs, { mtimeMs: stat.mtimeMs + 1, size: stat.size });
    expect(hasSeenCurrentVersion(abs, stat)).toBe(false);
    // info 再次读取命中文本缓存（不回源）：seen 必须重新登记为当前版本
    const cachedResult = readFileTextWithFingerprintCache(abs, stat);
    expect(cachedResult.text).toBe('seen via cache hit');
    expect(hasSeenCurrentVersion(abs, stat)).toBe(true);
    fsSync.unlinkSync(abs);
  });

  it('文件变更（指纹不匹配）自动回源读取新内容', () => {
    const abs = makeTempFile('version-1');
    readFileTextWithFingerprintCache(abs, statOf(abs));
    // info 覆写内容（size 变化 → 指纹失配 → 回源）
    fsSync.writeFileSync(abs, 'version-2-longer', 'utf-8');
    const result = readFileTextWithFingerprintCache(abs, statOf(abs));
    expect(result.text).toBe('version-2-longer');
    fsSync.unlinkSync(abs);
  });

  it('主动失效后即使指纹匹配也强制回源（文件不存在则抛错）', () => {
    const abs = makeTempFile('to-invalidate');
    const stat = statOf(abs);
    readFileTextWithFingerprintCache(abs, stat);
    invalidateCachedFileText(abs);
    fsSync.unlinkSync(abs);
    // info 缓存已失效且磁盘文件不存在：命中路径不成立 → 回源读取抛 ENOENT
    expect(() => readFileTextWithFingerprintCache(abs, stat)).toThrow();
  });

  it('LRU 淘汰：超上限后最旧条目被挤出（回源抛错），最新条目仍命中', () => {
    // info 填入 70 个条目（> 上限 64）：叠加此前用例遗留条目，Map 头部最旧段必被淘汰，
    // info paths[0] 位于本批最前，无论遗留多少都会被挤出（遗留条目只会排在它更前面）
    const paths: string[] = [];
    for (let i = 0; i < 70; i += 1) {
      const abs = makeTempFile(`lru-item-${i}`);
      paths.push(abs);
      readFileTextWithFingerprintCache(abs, statOf(abs));
    }
    // info 最旧条目 0：删除磁盘文件 + 旧指纹再读 → 已被淘汰 → 回源抛错
    const stat0 = statOf(paths[0]);
    fsSync.unlinkSync(paths[0]);
    expect(() =>
      readFileTextWithFingerprintCache(paths[0], stat0),
    ).toThrow();
    // info 最新条目 69：仍在缓存 → 删除磁盘文件后同 stat 读取命中
    const stat69 = statOf(paths[69]);
    fsSync.unlinkSync(paths[69]);
    const result = readFileTextWithFingerprintCache(paths[69], stat69);
    expect(result.text).toBe('lru-item-69');
  });
});

describe('invalidateCachedFileText', () => {
  it('失效不存在的条目静默无副作用', () => {
    expect(() =>
      invalidateCachedFileText(path.join(os.tmpdir(), 'never-cached.txt')),
    ).not.toThrow();
  });
});

describe('seen 登记与防过期编辑校验', () => {
  it('read_file 缓存读取后当前版本视为已读', () => {
    const abs = makeTempFile('seen me');
    const stat = statOf(abs);
    readFileTextWithFingerprintCache(abs, stat);
    expect(hasSeenCurrentVersion(abs, stat)).toBe(true);
    fsSync.unlinkSync(abs);
  });

  it('未读过的文件判定为未读（edit 门拒绝场景）', () => {
    const abs = makeTempFile('never read');
    expect(hasSeenCurrentVersion(abs, statOf(abs))).toBe(false);
    fsSync.unlinkSync(abs);
  });

  it('文件变更后旧 seen 判定为过期（读到旧版就改的拒绝场景）', () => {
    const abs = makeTempFile('v1');
    const oldStat = statOf(abs);
    readFileTextWithFingerprintCache(abs, oldStat);
    // info 外部修改文件（mtime/size 变化）：模型读过的版本已过期
    fsSync.writeFileSync(abs, 'v2 with different size', 'utf-8');
    expect(hasSeenCurrentVersion(abs, statOf(abs))).toBe(false);
    fsSync.unlinkSync(abs);
  });

  it('markFileSeen 登记后判定为已读（写工具写成功后模型知道自己写了什么）', () => {
    const abs = makeTempFile('written');
    const stat = statOf(abs);
    markFileSeen(abs, stat);
    expect(hasSeenCurrentVersion(abs, stat)).toBe(true);
    fsSync.unlinkSync(abs);
  });

  it('markFileSeen 更新旧版本指纹为最新（edit 后连续编辑无需重读）', () => {
    const abs = makeTempFile('v1');
    readFileTextWithFingerprintCache(abs, statOf(abs));
    // info 模拟 edit 写入新内容并登记
    fsSync.writeFileSync(abs, 'v2 content', 'utf-8');
    const newStat = statOf(abs);
    markFileSeen(abs, newStat);
    expect(hasSeenCurrentVersion(abs, newStat)).toBe(true);
    fsSync.unlinkSync(abs);
  });
});
