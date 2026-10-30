// 引入文件系统能力
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
// 引入临时目录能力
import { tmpdir } from 'node:os';
// 引入路径处理能力
import path from 'node:path';
// 引入待测保活校验
import { checkKeepList } from '../importGraphCheck';

// 临时目录登记表，测试结束后统一清理
const tempDirs: string[] = [];

// 创建临时仓库根并写入 package.json 作为锚点
function createRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'a7-keep-list-'));
  tempDirs.push(dir);
  writeFileSync(path.join(dir, 'package.json'), '{"name":"fixture"}', 'utf8');
  return dir;
}

// 按相对路径写文件并自动创建父目录
function writeSource(root: string, relative: string, content: string): void {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

// 创建空目录
function createEmptyDir(root: string, relative: string): void {
  mkdirSync(path.join(root, relative), { recursive: true });
}

// 测试结束后清理全部临时目录
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

// 保活校验行为约定
describe('checkKeepList', () => {
  // 存在且被 import/require/export-from 引用时判定为 ok
  it('存在且被多种方式引用的文件判定为 ok', () => {
    const root = createRoot();
    writeSource(root, 'src/lib/kept.ts', 'export const kept = 1;');
    writeSource(root, 'src/a.ts', ["import { kept } from './lib/kept';", 'export const a = kept;'].join('\n'));
    writeSource(root, 'src/b.ts', ["const kept = require('./lib/kept');", 'export const b = kept;'].join('\n'));
    writeSource(root, 'src/c.ts', ["export { kept } from './lib/kept';", 'export const c = 1;'].join('\n'));
    const result = checkKeepList(root, [{ id: 'kept', paths: ['src/lib/kept.ts'] }]);
    expect(result.keep).toEqual([{ id: 'kept', refs: 3 }]);
    expect(result.missing).toEqual([]);
    expect(result.violations).toEqual([]);
  });

  // 路径缺失时同时记录 missing 与 violation
  it('缺失路径记录 missing 与 violation', () => {
    const root = createRoot();
    const result = checkKeepList(root, [{ id: 'gone', paths: ['src/lib/gone.ts'] }]);
    expect(result.missing).toEqual([{ id: 'gone', paths: ['src/lib/gone.ts'] }]);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]?.id).toBe('gone');
  });

  // 存在但零引用且未声明 allowZeroRefs 时判定违规
  it('存在但零引用且未允许零引用时判定违规', () => {
    const root = createRoot();
    writeSource(root, 'src/orphan.ts', 'export const orphan = 1;');
    const result = checkKeepList(root, [{ id: 'orphan', paths: ['src/orphan.ts'] }]);
    expect(result.keep).toEqual([{ id: 'orphan', refs: 0 }]);
    expect(result.violations).toEqual([{ id: 'orphan', reason: '0 引用' }]);
  });

  // 允许零引用时零引用不产生违规
  it('允许零引用的条目零引用不违规', () => {
    const root = createRoot();
    writeSource(root, 'src/lazy.ts', 'export const lazy = 1;');
    const result = checkKeepList(root, [{ id: 'lazy', paths: ['src/lazy.ts'], allowZeroRefs: true }]);
    expect(result.keep).toEqual([{ id: 'lazy', refs: 0 }]);
    expect(result.violations).toEqual([]);
  });

  // 目录条目要求存在且非空
  it('非空目录判定为 ok，空目录判定为缺失', () => {
    const root = createRoot();
    writeSource(root, 'src/feature/index.ts', 'export const feature = 1;');
    writeSource(root, 'src/user.ts', ["import { feature } from './feature';", 'export const user = feature;'].join('\n'));
    createEmptyDir(root, 'src/empty');
    const result = checkKeepList(root, [
      { id: 'dirOk', paths: ['src/feature'] },
      { id: 'dirEmpty', paths: ['src/empty'] },
    ]);
    expect(result.keep).toEqual([
      { id: 'dirEmpty', refs: 0 },
      { id: 'dirOk', refs: 1 },
    ]);
    expect(result.missing).toEqual([{ id: 'dirEmpty', paths: ['src/empty'] }]);
    expect(result.violations).toEqual([{ id: 'dirEmpty', reason: '缺失路径: src/empty' }]);
  });

  // 同一文件多次引用同一目标只计一次
  it('同一文件重复引用只计 1 个引用文件', () => {
    const root = createRoot();
    writeSource(root, 'src/target.ts', 'export const target = 1;');
    writeSource(root, 'src/user.ts', [
      "import { target } from './target';",
      "import { target as again } from './target';",
      'export const user = target + again;',
    ].join('\n'));
    const result = checkKeepList(root, [{ id: 'target', paths: ['src/target.ts'] }]);
    expect(result.keep).toEqual([{ id: 'target', refs: 1 }]);
    expect(result.violations).toEqual([]);
  });

  // 动态 import 与 import type 均计入引用
  it('动态 import 与 import type 均计入引用', () => {
    const root = createRoot();
    writeSource(root, 'src/lazy.ts', 'export const lazy = 1;');
    writeSource(root, 'src/shape.ts', 'export interface Shape { size: number }');
    writeSource(root, 'src/user.ts', [
      "void import('./lazy');",
      "import type { Shape } from './shape';",
      'export const user: Shape = { size: 1 };',
    ].join('\n'));
    const result = checkKeepList(root, [
      { id: 'lazy', paths: ['src/lazy.ts'] },
      { id: 'shape', paths: ['src/shape.ts'] },
    ]);
    expect(result.keep).toEqual([
      { id: 'lazy', refs: 1 },
      { id: 'shape', refs: 1 },
    ]);
    expect(result.violations).toEqual([]);
  });

  // 允许零引用不能豁免路径缺失
  it('allowZeroRefs 条目缺失时仍判定违规', () => {
    const root = createRoot();
    const result = checkKeepList(root, [{ id: 'missingLazy', paths: ['src/missing.ts'], allowZeroRefs: true }]);
    expect(result.missing).toEqual([{ id: 'missingLazy', paths: ['src/missing.ts'] }]);
    expect(result.violations).toEqual([{ id: 'missingLazy', reason: '缺失路径: src/missing.ts' }]);
  });

  // 结果按 id 稳定排序
  it('结果按 id 稳定排序', () => {
    const root = createRoot();
    writeSource(root, 'src/zeta.ts', 'export const zeta = 1;');
    writeSource(root, 'src/alpha.ts', 'export const alpha = 1;');
    writeSource(root, 'src/user.ts', ["import './zeta';", "import './alpha';"].join('\n'));
    const result = checkKeepList(root, [
      { id: 'zeta', paths: ['src/zeta.ts'] },
      { id: 'alpha', paths: ['src/alpha.ts'] },
    ]);
    expect(result.keep.map((item) => item.id)).toEqual(['alpha', 'zeta']);
  });
});
