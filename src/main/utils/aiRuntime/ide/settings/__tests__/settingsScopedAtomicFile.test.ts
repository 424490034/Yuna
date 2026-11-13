// info 原子写：旧文件备份、临时文件替换与失败回滚
import * as path from 'node:path';

import { writeAtomicFile, type AtomicWriteIo } from '../settingsScopedAtomicFile';

// info 内存文件系统：模拟 rename 失败与回滚
interface MemoryIo {
  // info 注入实现
  io: AtomicWriteIo;
  // info 当前文件内容
  files: Map<string, string>;
  // info 指定 rename 第几次失败（源 → 目标）
  failRename?: { from: string; to: string; times: number };
}

// info 创建内存文件系统
function createMemoryIo(initial: Record<string, string> = {}): MemoryIo {
  const files = new Map<string, string>(Object.entries(initial));
  const state: MemoryIo = {
    files,
    io: {
      async mkdir() {
        return undefined;
      },
      async writeFile(file, content) {
        files.set(file, content);
      },
      async rename(from, to) {
        if (
          state.failRename &&
          state.failRename.from === from &&
          state.failRename.to === to &&
          state.failRename.times > 0
        ) {
          state.failRename.times -= 1;
          throw Object.assign(new Error('rename failed'), { code: 'EPERM' });
        }
        const content = files.get(from);
        if (content === undefined) {
          throw Object.assign(new Error('missing source'), { code: 'ENOENT' });
        }
        files.delete(from);
        files.set(to, content);
      },
      async remove(file) {
        files.delete(file);
      },
    },
  };
  return state;
}

describe('settingsScopedAtomicFile', () => {
  it('成功写入时替换旧文件并清理临时与备份文件', async () => {
    const file = path.join('ws', '.yuna', 'settings.json');
    const memory = createMemoryIo({ [file]: 'old' });
    await writeAtomicFile(file, 'new', memory.io);
    expect(memory.files.get(file)).toBe('new');
    expect([...memory.files.keys()].filter((item) => item.endsWith('.tmp') || item.endsWith('.bak'))).toEqual([]);
  });

  it('替换失败时回滚旧文件内容', async () => {
    const file = path.join('ws', '.yuna', 'settings.json');
    const memory = createMemoryIo({ [file]: 'old' });
    const tempPattern = `${file}.`;
    memory.failRename = { from: 'temp', to: file, times: 1 };
    // info rename 源名含进程号与序号，按目标命中失败规则
    memory.io.rename = async (from, to) => {
      if (to === file && from.startsWith(tempPattern)) {
        if (memory.failRename && memory.failRename.times > 0) {
          memory.failRename.times -= 1;
          throw Object.assign(new Error('rename failed'), { code: 'EPERM' });
        }
      }
      const content = memory.files.get(from);
      if (content === undefined) {
        throw Object.assign(new Error('missing source'), { code: 'ENOENT' });
      }
      memory.files.delete(from);
      memory.files.set(to, content);
    };
    await expect(writeAtomicFile(file, 'new', memory.io)).rejects.toThrow('rename failed');
    expect(memory.files.get(file)).toBe('old');
    expect([...memory.files.keys()].filter((item) => item.endsWith('.tmp') || item.endsWith('.bak'))).toEqual([]);
  });

  it('临时文件写入失败时旧文件保持不变', async () => {
    const file = path.join('ws', '.yuna', 'settings.json');
    const memory = createMemoryIo({ [file]: 'old' });
    memory.io.writeFile = async () => {
      throw new Error('disk full');
    };
    await expect(writeAtomicFile(file, 'new', memory.io)).rejects.toThrow('disk full');
    expect(memory.files.get(file)).toBe('old');
  });
});
