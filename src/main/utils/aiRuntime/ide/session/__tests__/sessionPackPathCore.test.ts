/**
 * 会话包路径安全单测
 * 覆盖相对路径规整、绝对路径/穿越拒绝与包文件落点约束。
 */
import path from 'node:path';

import {
  assertSessionPackPathInside,
  normalizeSessionPackFileName,
  normalizeSessionPackPath,
  resolveSessionPackFile,
} from '../sessionPackPathCore';
import { SessionPackError } from '../sessionPackTypes';

/** 捕获路径错误 */
function captureError(run: () => unknown): SessionPackError {
  try {
    run();
  } catch (error) {
    if (error instanceof SessionPackError) return error;
    throw error;
  }
  throw new Error('预期抛出 SessionPackError');
}

describe('sessionPackPathCore 规整与拒绝', () => {
  it('反斜杠归一为斜杠并去掉空段与当前目录段', () => {
    expect(normalizeSessionPackPath('  a\\b/./c//d  ', 'ref')).toBe('a/b/c/d');
  });

  it('拒绝绝对路径与盘符路径', () => {
    expect(captureError(() => normalizeSessionPackPath('/etc/passwd', 'ref')).code).toBe('UNSAFE_PATH');
    expect(captureError(() => normalizeSessionPackPath('C:\\tmp\\a', 'cwd')).code).toBe('UNSAFE_PATH');
    expect(captureError(() => normalizeSessionPackPath('\\\\server\\share', 'cwd')).code).toBe('UNSAFE_PATH');
  });

  it('拒绝路径穿越与空路径', () => {
    expect(captureError(() => normalizeSessionPackPath('../secret', 'ref')).code).toBe('UNSAFE_PATH');
    expect(captureError(() => normalizeSessionPackPath('a/../../b', 'ref')).code).toBe('UNSAFE_PATH');
    expect(captureError(() => normalizeSessionPackPath('   ', 'ref')).code).toBe('UNSAFE_PATH');
  });

  it('拒绝包文件名中的分隔符与穿越', () => {
    expect(captureError(() => normalizeSessionPackFileName('../evil.ypack')).code).toBe('UNSAFE_PATH');
    expect(captureError(() => normalizeSessionPackFileName('sub/evil.ypack')).code).toBe('UNSAFE_PATH');
    expect(captureError(() => normalizeSessionPackFileName('note.txt')).code).toBe('UNSAFE_PATH');
  });

  it('包文件名缺省回落到 ypack 扩展名', () => {
    expect(normalizeSessionPackFileName('  pack-1.ypack ')).toBe('pack-1.ypack');
  });

  it('包文件落点必须位于导出目录内', () => {
    const dir = path.resolve('D:/tmp/packs');
    const file = resolveSessionPackFile({ directory: dir, fileName: 'a.ypack' });
    expect(file).toBe(path.join(dir, 'a.ypack'));
    expect(assertSessionPackPathInside(dir, file)).toBe(file);
    expect(
      captureError(() => assertSessionPackPathInside(dir, path.resolve(dir, '..', 'evil.ypack'))).code,
    ).toBe('UNSAFE_PATH');
  });
});
