/**
 * @jest-environment node
 */
// info bootstrapUserData 引导测试：打包默认目录 + TEMP 重定向 + 失败回退

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 测试用临时根目录 */
let tempRoot = '';

/** 原始 execPath（用例结束还原） */
const originalExecPath = process.execPath;

/** 原始 argv（用例结束还原） */
const originalArgv = [...process.argv];

/** 需要备份还原的环境变量键 */
const ENV_KEYS = [
  'TEMP',
  'TMP',
  'YUNA_USER_DATA_DIR',
  'YUNA_DEBUG_USER_DATA',
  'YUNA_PORTABLE_DIR',
] as const;

/** 环境变量原值备份 */
const envBackup: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-bootstrap-'));
  for (const key of ENV_KEYS) {
    envBackup[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  process.execPath = originalExecPath;
  process.argv = [...originalArgv];
  for (const key of ENV_KEYS) {
    const value = envBackup[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
  jest.dontMock('electron');
});

/**
 * 以给定假安装目录执行一次 userData 引导
 * @param execDir 假安装目录（内含 yuna.exe）
 * @returns app.setPath 调用记录
 */
function runBootstrap(execDir: string): Array<[string, string]> {
  const exe = path.join(execDir, 'yuna.exe');
  fs.mkdirSync(execDir, { recursive: true });
  fs.writeFileSync(exe, '');
  process.execPath = exe;
  process.argv = [exe];
  const calls: Array<[string, string]> = [];
  jest.resetModules();
  jest.doMock('electron', () => ({
    app: {
      isPackaged: true,
      getPath: (name: string) =>
        name === 'appData' ? path.join(tempRoot, 'appData') : tempRoot,
      setPath: (name: string, value: string) => calls.push([name, value]),
    },
  }));
  jest.isolateModules(() => {
    jest.requireActual('../bootstrapUserData');
  });
  return calls;
}

/**
 * 写入安装器数据目录选择 INI（UTF-16LE 带 BOM，与 NSIS WriteINIStr 一致）
 * @param execDir 假安装目录
 * @param mode system / yuna_database / custom
 * @param root 自定义数据根目录
 */
function writeChoice(execDir: string, mode: string, root = ''): void {
  const text = `[data]\nmode=${mode}\nroot=${root}\n`;
  fs.writeFileSync(
    path.join(execDir, 'yuna-data.ini'),
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]),
  );
}

describe('bootstrapUserData', () => {
  it('打包默认目录成功后 userData、共享目录 env 与 TEMP/TMP 都指向新目录', () => {
    const candidate = path.join(tempRoot, 'yuna_database');

    const calls = runBootstrap(path.join(tempRoot, 'yuna_prod'));

    expect(calls).toContainEqual(['userData', candidate]);
    expect(process.env.YUNA_USER_DATA_DIR).toBe(candidate);
    expect(process.env.TEMP).toBe(path.join(candidate, 'temp'));
    expect(process.env.TMP).toBe(path.join(candidate, 'temp'));
    expect(fs.statSync(path.join(candidate, 'temp')).isDirectory()).toBe(true);
  });

  it('新目录不可用时保持 Electron 默认 userData 且不改 TEMP', () => {
    // 用同名文件占住 yuna_database，令目录创建与写探测失败
    fs.writeFileSync(path.join(tempRoot, 'yuna_database'), 'occupied');
    process.env.TEMP = path.join(tempRoot, 'os-temp');
    process.env.TMP = path.join(tempRoot, 'os-temp');

    const calls = runBootstrap(path.join(tempRoot, 'yuna_prod'));

    expect(calls).toEqual([]);
    expect(process.env.YUNA_USER_DATA_DIR).toBe(tempRoot);
    expect(process.env.TEMP).toBe(path.join(tempRoot, 'os-temp'));
    expect(process.env.TMP).toBe(path.join(tempRoot, 'os-temp'));
  });

  it('安装器选择 system 时不改 userData 与 TEMP', () => {
    const execDir = path.join(tempRoot, 'yuna_prod');
    fs.mkdirSync(execDir, { recursive: true });
    writeChoice(execDir, 'system');
    process.env.TEMP = path.join(tempRoot, 'os-temp');
    process.env.TMP = path.join(tempRoot, 'os-temp');

    const calls = runBootstrap(execDir);

    expect(calls).toEqual([]);
    expect(process.env.YUNA_USER_DATA_DIR).toBe(tempRoot);
    expect(process.env.TEMP).toBe(path.join(tempRoot, 'os-temp'));
    expect(process.env.TMP).toBe(path.join(tempRoot, 'os-temp'));
  });

  it('安装器选择 custom 时使用自定义数据根目录并重定向 TEMP', () => {
    const execDir = path.join(tempRoot, 'yuna_prod');
    fs.mkdirSync(execDir, { recursive: true });
    const root = path.join(tempRoot, 'custom-root');
    writeChoice(execDir, 'custom', root);

    const calls = runBootstrap(execDir);

    expect(calls).toContainEqual(['userData', root]);
    expect(process.env.YUNA_USER_DATA_DIR).toBe(root);
    expect(process.env.TEMP).toBe(path.join(root, 'temp'));
    expect(process.env.TMP).toBe(path.join(root, 'temp'));
  });

  it('安装器选择 custom 但目录不可用时回退系统默认', () => {
    const execDir = path.join(tempRoot, 'yuna_prod');
    fs.mkdirSync(execDir, { recursive: true });
    const blockedRoot = path.join(tempRoot, 'blocked-root');
    fs.writeFileSync(blockedRoot, 'occupied');
    writeChoice(execDir, 'custom', blockedRoot);
    process.env.TEMP = path.join(tempRoot, 'os-temp');
    process.env.TMP = path.join(tempRoot, 'os-temp');

    const calls = runBootstrap(execDir);

    expect(calls).toEqual([]);
    expect(process.env.YUNA_USER_DATA_DIR).toBe(tempRoot);
    expect(process.env.TEMP).toBe(path.join(tempRoot, 'os-temp'));
  });

  it('安装器选择 yuna_database 时沿用安装目录同级默认目录', () => {
    const execDir = path.join(tempRoot, 'yuna_prod');
    fs.mkdirSync(execDir, { recursive: true });
    writeChoice(execDir, 'yuna_database');

    const calls = runBootstrap(execDir);
    const candidate = path.join(tempRoot, 'yuna_database');

    expect(calls).toContainEqual(['userData', candidate]);
    expect(process.env.TEMP).toBe(path.join(candidate, 'temp'));
  });
});
