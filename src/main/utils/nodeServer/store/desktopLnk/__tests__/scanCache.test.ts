// info 扫描缓存与增量 diff 测试（纯函数：buildLnkDiff / mergeScanResult）
// info mock electron-store 避免持久化依赖（scanCache 继承 BasicsModel）

import { buildLnkDiff, mergeScanResult } from '../scanCache';
import { LnkFiles, ScanEntry, ScanSourceId } from '../../../types/desktopLnk';

jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
    has: jest.fn(),
  })),
);

// 构造 LnkFiles 测试对象（含 mtimeMs 供增量 diff 比对）
const f = (p: string, m = 1): LnkFiles => ({
  lnkPath: p,
  name: p.split('\\').pop()?.replace('.lnk', ''),
  iconPath: `icon:${p}`,
  id: `id:${p}`,
  targetPath: `t:${p}`,
  mtimeMs: m,
});

// 构造 ScanEntry 测试对象（source 标注来源，供 toSkeleton 透传）
const e = (p: string, m = 1, source: ScanSourceId = 'userDesktop'): ScanEntry => ({
  path: p,
  mtimeMs: m,
  source,
});

describe('buildLnkDiff', () => {
  // info 首次全量：全部 toProcess，无复用无删除
  it('首次全量：全部 toProcess', () => {
    const entries = [e('C:\\a.lnk', 1)];
    const d = buildLnkDiff(undefined, entries);
    expect(d.toProcess.map((i) => i.lnkPath)).toEqual(['C:\\a.lnk']);
    expect(d.toProcess[0].source).toBe('userDesktop');
    expect(d.reused).toEqual([]);
    expect(d.removedPaths).toEqual([]);
  });

  // info 一致：全部 reused，无 toProcess 无删除
  it('一致：全部 reused，无 toProcess', () => {
    const cached = [f('C:\\a.lnk', 1)];
    const entries = [e('C:\\a.lnk', 1)];
    const d = buildLnkDiff(cached, entries);
    expect(d.toProcess).toEqual([]);
    expect(d.reused.map((i) => i.lnkPath)).toEqual(['C:\\a.lnk']);
    expect(d.removedPaths).toEqual([]);
  });

  // info 旧缓存缺 mtimeMs 记录：视为未变化复用（兼容历史数据）
  it('旧缓存无 mtime 记录视为复用', () => {
    const legacy = { ...f('C:\\a.lnk', 1), mtimeMs: undefined };
    const entries = [e('C:\\a.lnk', 7)];
    const d = buildLnkDiff([legacy], entries);
    expect(d.toProcess).toEqual([]);
    expect(d.reused.map((i) => i.lnkPath)).toEqual(['C:\\a.lnk']);
  });

  // info 增量：新增+变更 toProcess，复用不变项
  it('增量：新增+变更 toProcess，复用不变项', () => {
    const cached = [f('C:\\a.lnk', 1), f('C:\\b.lnk', 1)];
    const entries = [
      e('C:\\a.lnk', 9), // 变更 → 重新解析
      e('C:\\b.lnk', 1), // 未变 → 复用
      e('C:\\c.lnk', 5, 'userStartMenu'), // 新增 → 解析（透传来源）
    ];
    const d = buildLnkDiff(cached, entries);
    expect(d.toProcess.map((i) => i.lnkPath)).toEqual(['C:\\a.lnk', 'C:\\c.lnk']);
    expect(d.toProcess.find((i) => i.lnkPath === 'C:\\c.lnk')?.source).toBe(
      'userStartMenu',
    );
    expect(d.reused.map((i) => i.lnkPath)).toEqual(['C:\\b.lnk']);
    expect(d.removedPaths).toEqual([]); // a/b 均在当前集合，无删除
  });

  // info 删除：缓存中存在但当前缺失的 lnkPath 进入 removedPaths
  it('删除：缓存中存在但当前缺失的 lnkPath 进入 removedPaths', () => {
    const cached = [f('C:\\a.lnk', 1), f('C:\\b.lnk', 1)];
    const entries = [e('C:\\a.lnk', 1)]; // b 已删除
    const d = buildLnkDiff(cached, entries);
    expect(d.toProcess).toEqual([]);
    expect(d.reused.map((i) => i.lnkPath)).toEqual(['C:\\a.lnk']);
    expect(d.removedPaths).toEqual(['C:\\b.lnk']);
  });
});

describe('mergeScanResult', () => {
  // info 合并去重并按删除剔除
  it('合并去重并按删除剔除', () => {
    const d = {
      toProcess: [f('C:\\c.lnk')],
      reused: [f('C:\\b.lnk')],
      removedPaths: ['C:\\a.lnk'],
    };
    const merged = mergeScanResult(d, [f('C:\\c.lnk')]);
    expect(merged.map((i) => i.lnkPath).sort()).toEqual(['C:\\b.lnk', 'C:\\c.lnk']);
  });
});