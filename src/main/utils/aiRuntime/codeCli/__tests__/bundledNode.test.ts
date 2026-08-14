// info 内置 node/npm 路径解析测试（dev 与打包双模式）

// info Mock Electron app（bundledNode 依赖 app.getAppPath / isPackaged）
jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => '/fake/app',
  },
}));

import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  getBundledNodeDir,
  getBundledNodeBinDir,
  getNodeExecutablePath,
  getNpmCliJsPath,
  getCliPrefixDir,
  getCliBinDir,
} from '../bundledNode';

describe('getBundledNodeDir', () => {
  it('dev 模式指向 appPath/resources/bin/<platform>-<arch>', () => {
    const dir = getBundledNodeDir();
    expect(dir).toBe(join('/fake/app', 'resources', 'bin', `${process.platform}-${process.arch}`));
  });
});

describe('getBundledNodeBinDir', () => {
  it('win32 为 node 目录本身，其他平台为 nodeDir/bin', () => {
    const binDir = getBundledNodeBinDir();
    if (process.platform === 'win32') {
      expect(binDir).toBe(getBundledNodeDir());
    } else {
      expect(binDir).toBe(join(getBundledNodeDir(), 'bin'));
    }
  });
});

describe('getNodeExecutablePath', () => {
  it('win32 返回 node.exe，其他平台返回 node', () => {
    const exe = getNodeExecutablePath();
    if (process.platform === 'win32') {
      expect(exe).toBe(join(getBundledNodeBinDir(), 'node.exe'));
    } else {
      expect(exe).toBe(join(getBundledNodeBinDir(), 'node'));
    }
  });
});

describe('getNpmCliJsPath', () => {
  it('指向 node_modules/npm/bin/npm-cli.js', () => {
    expect(getNpmCliJsPath()).toBe(join(getBundledNodeDir(), 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  });
});

describe('用户目录安装前缀', () => {
  it('getCliPrefixDir 为 homedir/.code-cli', () => {
    expect(getCliPrefixDir()).toBe(join(homedir(), '.code-cli'));
  });

  it('getCliBinDir 为 prefix/bin', () => {
    expect(getCliBinDir()).toBe(join(getCliPrefixDir(), 'bin'));
  });
});
