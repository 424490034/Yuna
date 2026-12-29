/**
 * @jest-environment node
 */
// info 工作区根目录守卫测试：禁止选择应用数据目录或软件安装目录及其内部/父目录

import path from 'node:path';
import { guardWorkspaceInstallDir, guardWorkspaceRoot } from '../workspaceRootGuard';

/** 测试用数据目录 */
const dataDir = path.join(process.cwd(), '__fixtures__', 'yuna_database');

/** 测试用软件安装目录（与数据目录不共享父目录，避免用例相互干扰） */
const installDir = path.join(process.cwd(), '__fixtures_install__', 'yuna_prod');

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

  it('软件安装目录本身与内部目录被拒绝', () => {
    expect(guardWorkspaceRoot(installDir, dataDir, installDir)).toEqual({
      ok: false,
      error: 'workspace-in-install-dir',
    });
    expect(
      guardWorkspaceRoot(path.join(installDir, 'resources'), dataDir, installDir),
    ).toEqual({ ok: false, error: 'workspace-in-install-dir' });
  });

  it('包含软件安装目录的父目录被拒绝', () => {
    expect(
      guardWorkspaceRoot(path.dirname(installDir), dataDir, installDir),
    ).toEqual({ ok: false, error: 'workspace-contains-install-dir' });
  });

  it('与安装目录仅有相同前缀的兄弟目录不误伤', () => {
    expect(
      guardWorkspaceRoot(`${installDir}_backup`, dataDir, installDir),
    ).toEqual({ ok: true });
  });

  it('安装目录守卫独立函数与整体守卫口径一致', () => {
    expect(guardWorkspaceInstallDir(installDir, installDir)).toEqual({
      ok: false,
      error: 'workspace-in-install-dir',
    });
    expect(
      guardWorkspaceInstallDir(path.join(process.cwd(), 'src'), installDir),
    ).toEqual({ ok: true });
  });

  it('缺省读取 YUNA_INSTALL_DIR 环境变量', () => {
    const previous = process.env.YUNA_INSTALL_DIR;
    process.env.YUNA_INSTALL_DIR = installDir;
    try {
      expect(guardWorkspaceRoot(installDir, dataDir)).toEqual({
        ok: false,
        error: 'workspace-in-install-dir',
      });
    } finally {
      if (previous === undefined) delete process.env.YUNA_INSTALL_DIR;
      else process.env.YUNA_INSTALL_DIR = previous;
    }
  });
});
