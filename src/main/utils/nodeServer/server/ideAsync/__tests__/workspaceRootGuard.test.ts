/**
 * @jest-environment node
 */
// info 工作区根目录守卫测试：禁止选择应用数据目录及其内部/父目录

import path from 'node:path';
import { guardWorkspaceRoot } from '../workspaceRootGuard';

/** 测试用数据目录 */
const dataDir = path.join(process.cwd(), '__fixtures__', 'yuna_database');

describe('guardWorkspaceRoot', () => {
  it('未设置数据目录时不拦截', () => {
    expect(guardWorkspaceRoot(path.join(dataDir, 'sub'), undefined)).toEqual({
      ok: true,
    });
  });

  it('数据目录本身与内部目录被拒绝', () => {
    expect(guardWorkspaceRoot(dataDir, dataDir)).toEqual({
      ok: false,
      error: 'workspace-in-user-data',
    });
    expect(guardWorkspaceRoot(path.join(dataDir, 'sub'), dataDir)).toEqual({
      ok: false,
      error: 'workspace-in-user-data',
    });
  });

  it('包含数据目录的父目录被拒绝', () => {
    expect(
      guardWorkspaceRoot(path.join(process.cwd(), '__fixtures__'), dataDir),
    ).toEqual({ ok: false, error: 'workspace-contains-user-data' });
  });

  it('仅有相同前缀的兄弟目录不误伤', () => {
    expect(
      guardWorkspaceRoot(`${dataDir}_other`, dataDir),
    ).toEqual({ ok: true });
  });

  it('无关目录放行', () => {
    expect(
      guardWorkspaceRoot(path.join(process.cwd(), 'src'), dataDir),
    ).toEqual({ ok: true });
  });

  it('缺省读取 YUNA_USER_DATA_DIR 环境变量', () => {
    const previous = process.env.YUNA_USER_DATA_DIR;
    process.env.YUNA_USER_DATA_DIR = dataDir;
    try {
      expect(guardWorkspaceRoot(path.join(dataDir, 'sub'))).toEqual({
        ok: false,
        error: 'workspace-in-user-data',
      });
    } finally {
      if (previous === undefined) delete process.env.YUNA_USER_DATA_DIR;
      else process.env.YUNA_USER_DATA_DIR = previous;
    }
  });
});
