// info workspacePath 沙箱单测：相对路径解析、根目录语义与穿越防御
import { resolveInRoot } from './workspacePath';

describe('resolveInRoot', () => {
  it('空串与 `.` 解析为根目录本身', () => {
    expect(resolveInRoot('D:\\ws', '')).toBe('D:\\ws');
    expect(resolveInRoot('D:\\ws', '.')).toBe('D:\\ws');
  });

  it('相对子路径解析到根内绝对路径', () => {
    expect(resolveInRoot('D:\\ws', 'a\\b.txt')).toBe('D:\\ws\\a\\b.txt');
    expect(resolveInRoot('D:\\ws', 'a/b.txt')).toBe('D:\\ws\\a\\b.txt');
  });

  it('深层子目录保持根前缀', () => {
    const r = resolveInRoot('D:\\ws', 'src\\main\\utils\\index.ts');
    expect(r).toBe('D:\\ws\\src\\main\\utils\\index.ts');
  });

  it('绝对路径直接拒绝', () => {
    expect(resolveInRoot('D:\\ws', 'D:\\other\\secret.txt')).toBeNull();
    expect(resolveInRoot('D:\\ws', 'C:\\evil.txt')).toBeNull();
  });

  it('纯上跳路径剥除前导 .. 后落入根内（安全但不越界）', () => {
    // info 剥除语义：../x 归一为根内 x，不可能逃出根目录
    expect(resolveInRoot('D:\\ws', '..\\x.txt')).toBe('D:\\ws\\x.txt');
    expect(resolveInRoot('D:\\ws', '..\\..\\etc')).toBe('D:\\ws\\etc');
  });

  it('中段上跳被 normalize 收敛后仍受根前缀校验约束', () => {
    // info a/../b 归一为 b，位于根内
    expect(resolveInRoot('D:\\ws', 'a\\..\\b.txt')).toBe('D:\\ws\\b.txt');
  });

  it('UNC 风格绝对路径拒绝', () => {
    expect(resolveInRoot('D:\\ws', '\\\\server\\share\\f.txt')).toBeNull();
  });

  it('根路径为正斜杠形式时仍正确解析（openPath 存储值未经 normalize 的场景）', () => {
    expect(resolveInRoot('D:/code/ws', 'a.txt')).toBe('D:\\code\\ws\\a.txt');
    expect(resolveInRoot('D:/code/ws', '')).toBe('D:\\code\\ws');
    expect(resolveInRoot('D:/code/ws', '..\\x.txt')).toBe('D:\\code\\ws\\x.txt');
  });
});
