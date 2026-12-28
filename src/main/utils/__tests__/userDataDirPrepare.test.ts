import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  prepareUserDataDir,
  resolveEffectiveUserDataDir,
  resolveUserDataTempDir,
  type UserDataDirPrepareFs,
} from '../userDataDirPrepare';

/** 测试用临时根目录 */
let testRoot = '';

beforeEach(() => {
  testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-userdata-prepare-'));
});

afterEach(() => {
  fs.rmSync(testRoot, { recursive: true, force: true });
});

/**
 * 构造可注入的文件系统能力
 * @param overrides 需要覆盖的方法
 * @returns 完整的文件系统能力
 */
const createIo = (
  overrides: Partial<UserDataDirPrepareFs> = {},
): UserDataDirPrepareFs => ({
  mkdirSync: (dir, options) => fs.mkdirSync(dir, options),
  statSync: (target) => fs.statSync(target),
  writeFileSync: (target, content) => fs.writeFileSync(target, content),
  unlinkSync: (target) => fs.unlinkSync(target),
  ...overrides,
});

describe('prepareUserDataDir', () => {
  it('目录不存在时创建并写入探测成功后返回 true', () => {
    const dir = path.join(testRoot, 'yuna_database');

    expect(prepareUserDataDir(dir)).toBe(true);
    expect(fs.statSync(dir).isDirectory()).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('目录已存在时同样返回 true', () => {
    const dir = path.join(testRoot, 'yuna_database');
    fs.mkdirSync(dir);

    expect(prepareUserDataDir(dir)).toBe(true);
  });

  it('路径被文件占用时返回 false', () => {
    const occupied = path.join(testRoot, 'occupied');
    fs.writeFileSync(occupied, 'not a directory');

    expect(prepareUserDataDir(occupied)).toBe(false);
  });

  it('创建目录失败时返回 false', () => {
    const io = createIo({
      mkdirSync: () => {
        throw new Error('EPERM');
      },
    });

    expect(prepareUserDataDir(path.join(testRoot, 'denied'), io)).toBe(false);
  });

  it('写入探测文件失败时返回 false', () => {
    const io = createIo({
      writeFileSync: () => {
        throw new Error('EPERM');
      },
    });

    expect(prepareUserDataDir(path.join(testRoot, 'readonly'), io)).toBe(false);
  });

  it('探测文件清理失败不改变可写判断', () => {
    const io = createIo({
      unlinkSync: () => {
        throw new Error('EBUSY');
      },
    });

    expect(
      prepareUserDataDir(path.join(testRoot, 'cleanup-fail'), io),
    ).toBe(true);
  });
});

describe('resolveEffectiveUserDataDir', () => {
  it('非打包默认决策原样返回', () => {
    expect(
      resolveEffectiveUserDataDir({
        dir: 'D:/custom',
        source: 'portable-env',
        portable: true,
      }),
    ).toBe('D:/custom');
  });

  it('打包默认目录准备成功时启用该目录', () => {
    const dir = path.join(testRoot, 'yuna_database');

    expect(
      resolveEffectiveUserDataDir({
        dir,
        source: 'packaged-default',
        portable: false,
      }),
    ).toBe(dir);
  });

  it('打包默认目录准备失败时回落 Electron 默认', () => {
    const io = createIo({
      mkdirSync: () => {
        throw new Error('EPERM');
      },
    });

    expect(
      resolveEffectiveUserDataDir(
        {
          dir: path.join(testRoot, 'denied'),
          source: 'packaged-default',
          portable: false,
        },
        io,
      ),
    ).toBeNull();
  });

  it('打包默认目录为空时回落 Electron 默认', () => {
    expect(
      resolveEffectiveUserDataDir({
        dir: null,
        source: 'packaged-default',
        portable: false,
      }),
    ).toBeNull();
  });
});

describe('resolveUserDataTempDir', () => {
  it('返回 userData 下的 temp 子目录', () => {
    const userDataDir = path.join(testRoot, 'yuna_database');

    expect(resolveUserDataTempDir(userDataDir)).toBe(
      path.join(userDataDir, 'temp'),
    );
  });
});
