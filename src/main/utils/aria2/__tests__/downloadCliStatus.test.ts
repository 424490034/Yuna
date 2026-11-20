import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDownloadCliCommand,
  getDownloadCliStatus,
  getDownloadExtensionStatus,
  hasGlobalDownloadCliCommand,
  resolveDownloadCliDirectory,
  resolveDownloadExtensionDirectory,
} from '../downloadCliStatus';
import { getSystemProtocolStatus } from '../downloadCliIntegration';

describe('downloadCliStatus', () => {
  let repoRoot: string;
  let userDataDir: string;

  beforeEach(() => {
    repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-repo-'));
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cli-user-'));
  });

  afterEach(() => {
    fs.rmSync(repoRoot, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  });

  it('开发环境解析到 tools/download-cli', () => {
    expect(
      resolveDownloadCliDirectory({
        isPackaged: false,
        repoRoot,
      }),
    ).toBe(path.join(repoRoot, 'tools', 'download-cli'));
  });

  it('打包环境解析到 resources/download-cli', () => {
    expect(
      resolveDownloadCliDirectory({
        isPackaged: true,
        resourcesPath: path.join(repoRoot, 'resources'),
      }),
    ).toBe(path.join(repoRoot, 'resources', 'download-cli'));
  });

  it('浏览器扩展目录复用 userData 下的 relay 已安装副本', () => {
    const expected = path.join(userDataDir, 'browser-relay', 'extension');
    expect(resolveDownloadExtensionDirectory({ userDataDir })).toBe(expected);
    expect(getDownloadExtensionStatus({ userDataDir })).toEqual({
      directory: expected,
      available: false,
    });

    fs.mkdirSync(expected, { recursive: true });
    expect(getDownloadExtensionStatus({ userDataDir }).available).toBe(true);
  });

  it('命令对路径加引号并附带 list 子命令', () => {
    expect(buildDownloadCliCommand('C:\\Program Files\\Yuna\\cli.js')).toBe(
      'node "C:\\Program Files\\Yuna\\cli.js" list',
    );
  });

  it('检测 PATH 中的全局命令', () => {
    const binDir = path.join(repoRoot, 'bin');
    expect(
      hasGlobalDownloadCliCommand({
        platform: 'win32',
        env: { PATH: binDir },
        exists: (target) => target === path.join(binDir, 'yuna-download.cmd'),
      }),
    ).toBe(true);
    expect(
      hasGlobalDownloadCliCommand({
        platform: 'linux',
        env: { PATH: binDir },
        exists: () => false,
      }),
    ).toBe(false);
  });

  it('内置 CLI 可用时返回版本、路径与 endpoint 文件', () => {
    const cliDir = path.join(repoRoot, 'tools', 'download-cli');
    fs.mkdirSync(path.join(cliDir, 'bin'), { recursive: true });
    fs.writeFileSync(
      path.join(cliDir, 'package.json'),
      JSON.stringify({ version: '1.0.0' }),
    );
    fs.writeFileSync(
      path.join(cliDir, 'bin', 'yuna-download.js'),
      '#!/usr/bin/env node\n',
    );

    const status = getDownloadCliStatus({
      repoRoot,
      isPackaged: false,
      userDataDir,
      platform: 'linux',
      env: { PATH: '' },
    });
    expect(status.available).toBe(true);
    expect(status.version).toBe('1.0.0');
    expect(status.scriptPath).toBe(
      path.join(cliDir, 'bin', 'yuna-download.js'),
    );
    expect(status.endpointFile).toBe(
      path.join(userDataDir, 'aria2', 'cli-endpoint.json'),
    );
    expect(status.globalCommandDetected).toBe(false);
  });

  it('非 Windows 平台不执行协议注册检测', async () => {
    const status = await getSystemProtocolStatus({ platform: 'linux' });
    expect(status.supported).toBe(false);
    expect(status.yuna).toBeNull();
    expect(status.magnet).toBeNull();
    expect(status.settingsTarget).toBeNull();
  });

  it('Windows 平台汇总 yuna 与 magnet 注册状态', async () => {
    const queried: string[] = [];
    const status = await getSystemProtocolStatus({
      platform: 'win32',
      query: async (scheme) => {
        queried.push(scheme);
        return scheme === 'yuna';
      },
    });
    expect(queried.sort()).toEqual(['magnet', 'yuna']);
    expect(status.supported).toBe(true);
    expect(status.yuna).toBe(true);
    expect(status.magnet).toBe(false);
    expect(status.settingsTarget).toBe('ms-settings:defaultapps');
  });
});
