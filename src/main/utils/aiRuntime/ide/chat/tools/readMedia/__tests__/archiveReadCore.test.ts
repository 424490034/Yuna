/**
 * archiveReadCore 测试 — 成员路径安全、选择与渲染。
 */
import {
  formatByteSize,
  isBinaryBuffer,
  normalizeArchiveMemberName,
  renderArchiveMemberList,
  selectArchiveMember,
} from '../archiveReadCore';
import type { ArchiveMember } from '../mediaReadCoreTypes';

/** 构造成员 */
function member(name: string, size = 10): ArchiveMember {
  return {
    name,
    size,
    compressedSize: size,
    isDirectory: name.endsWith('/'),
  };
}

describe('normalizeArchiveMemberName 路径安全', () => {
  it('合法相对路径归一为 POSIX 格式', () => {
    expect(normalizeArchiveMemberName('dir\\a.txt')).toBe('dir/a.txt');
    expect(normalizeArchiveMemberName('./dir//a.txt')).toBe('dir/a.txt');
  });

  it('拒绝穿越、绝对、盘符与 UNC 路径', () => {
    expect(normalizeArchiveMemberName('../a.txt')).toBeNull();
    expect(normalizeArchiveMemberName('dir/../../a.txt')).toBeNull();
    expect(normalizeArchiveMemberName('/etc/passwd')).toBeNull();
    expect(normalizeArchiveMemberName('C:\\ws\\a.txt')).toBeNull();
    expect(normalizeArchiveMemberName('\\\\server\\share\\a.txt')).toBeNull();
    expect(normalizeArchiveMemberName('')).toBeNull();
    expect(normalizeArchiveMemberName('a\0b')).toBeNull();
  });
});

describe('selectArchiveMember 选择语义', () => {
  const members = [
    member('a.txt'),
    member('dir/b.txt'),
    member('other/b.txt'),
    member('dir/'),
  ];

  it('精确路径命中', () => {
    const result = selectArchiveMember(members, 'dir/b.txt');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('dir/b.txt');
    }
  });

  it('唯一 basename 命中', () => {
    const result = selectArchiveMember(members, 'a.txt');
    expect(result.ok).toBe(true);
  });

  it('多义 basename 报错并提示完整路径', () => {
    const result = selectArchiveMember(members, 'b.txt');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('member_not_found');
      expect(result.message).toContain('不唯一');
    }
  });

  it('目录成员与缺失成员报错', () => {
    const directory = selectArchiveMember(members, 'dir');
    expect(directory.ok).toBe(false);
    const missing = selectArchiveMember(members, 'missing.txt');
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.message).toContain('可用成员');
    }
  });

  it('穿越路径直接拒绝', () => {
    const result = selectArchiveMember(members, '../a.txt');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorKind).toBe('unsafe_member');
    }
  });

  it('路径安全的成员才可读，目录不会返回', () => {
    const result = selectArchiveMember([member('dir/')], 'dir');
    expect(result.ok).toBe(false);
  });
});

describe('渲染与工具函数', () => {
  it('清单跳过不安全成员并标注数量', () => {
    const text = renderArchiveMemberList({
      archiveName: 'a.zip',
      format: 'zip',
      members: [member('a.txt'), member('../evil.txt'), member('dir/')],
      truncated: false,
    });
    expect(text).toContain('a.zip');
    expect(text).toContain('a.txt');
    expect(text).toContain('已跳过 1 个不安全路径成员');
    expect(text).not.toContain('../evil.txt');
  });

  it('二进制判定基于 NUL 字节', () => {
    expect(isBinaryBuffer(Buffer.from('hello'))).toBe(false);
    expect(isBinaryBuffer(Buffer.from([0x68, 0x00, 0x69]))).toBe(true);
  });

  it('字节数展示', () => {
    expect(formatByteSize(1024)).toBe('1.0 KB');
    expect(formatByteSize(1536)).toBe('1.5 KB');
    expect(formatByteSize(2048 * 1024)).toBe('2.0 MB');
  });
});
