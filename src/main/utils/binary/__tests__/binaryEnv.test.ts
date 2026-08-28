/**
 * @jest-environment node
 */
// binaryEnv 路径解析与环境变量工具单元测试

import { delimiter, resolve, join } from 'path';
import { homedir } from 'os';

// info 顶层 mock fs：命名空间对象属性不可配置，无法 spyOn existsSync，改用工厂替换
// info 默认 existsSync 返回 true（未解包场景由用例内 mockReturnValue(false) 覆盖）
jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    existsSync: jest.fn(() => true),
    mkdirSync: jest.fn(),
  };
});

import { existsSync } from 'fs';
import {
  getRuntimeBinDir,
  getBinaryShimsDir,
  getBinarySearchDirs,
  getMiseDir,
  getMiseShimsDir,
  getMiseInstallsDir,
  getMinGitDir,
  getMinGitCmdDir,
  getMinGitCmdDirIfExists,
  getMinGitUsrBinDir,
  getBinaryExecutionEnv,
  getBinaryIsolatedHomeEnv,
  dedupePathSegments,
  mergeBinaryExecutionEnv,
  getBinaryEnv,
} from '../binaryEnv';

const RUNTIME_BIN = resolve(join(homedir(), '.yuan-platform', 'bin'));

describe('binaryEnv', () => {
  describe('getRuntimeBinDir', () => {
    it('should return ~/.yuan-platform/bin', () => {
      expect(getRuntimeBinDir()).toBe(RUNTIME_BIN);
    });
  });
  describe('getBinaryShimsDir', () => {
    it('should return ~/.yuan-platform/bin/shims', () => {
      expect(getBinaryShimsDir()).toBe(join(RUNTIME_BIN, 'shims'));
    });
  });
  describe('getBinarySearchDirs', () => {
    it('should return mise shims dir first, then runtime bin dir', () => {
      const dirs = getBinarySearchDirs();
      expect(dirs).toHaveLength(2);
      expect(dirs[0]).toBe(join(RUNTIME_BIN, 'mise', 'shims'));
      expect(dirs[1]).toBe(RUNTIME_BIN);
    });
  });
  describe('mise path functions', () => {
    it('getMiseDir should return ~/.yuan-platform/bin/mise', () => {
      expect(getMiseDir()).toBe(join(RUNTIME_BIN, 'mise'));
    });
    it('getMiseShimsDir should return mise/shims', () => {
      expect(getMiseShimsDir()).toBe(join(RUNTIME_BIN, 'mise', 'shims'));
    });
    it('getMiseInstallsDir should return mise/installs', () => {
      expect(getMiseInstallsDir()).toBe(join(RUNTIME_BIN, 'mise', 'installs'));
    });
  });
  describe('MinGit path functions', () => {
    it('getMinGitDir should return ~/.yuan-platform/bin/mingit', () => {
      expect(getMinGitDir()).toBe(join(RUNTIME_BIN, 'mingit'));
    });
    it('getMinGitCmdDir should return mingit/cmd', () => {
      expect(getMinGitCmdDir()).toBe(join(RUNTIME_BIN, 'mingit', 'cmd'));
    });
    it('getMinGitUsrBinDir should return mingit/usr/bin', () => {
      expect(getMinGitUsrBinDir()).toBe(join(RUNTIME_BIN, 'mingit', 'usr', 'bin'));
    });
    it('getMinGitCmdDirIfExists returns cmd dir on win32 when git.exe unpacked', () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32' });
      // info 默认 mock 返回 true：git.exe 存在即返回 cmd 目录（不 mockImplementation，避免 getMinGitCmdDir 触发 existsSync 递归）
      (existsSync as jest.Mock).mockReturnValue(true);
      try {
        expect(getMinGitCmdDirIfExists()).toBe(join(RUNTIME_BIN, 'mingit', 'cmd'));
      } finally {
        (existsSync as jest.Mock).mockReturnValue(true);
        Object.defineProperty(process, 'platform', { value: originalPlatform });
      }
    });
    it('getMinGitCmdDirIfExists returns null on win32 when git.exe missing', () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32' });
      (existsSync as jest.Mock).mockReturnValue(false);
      try {
        expect(getMinGitCmdDirIfExists()).toBeNull();
      } finally {
        (existsSync as jest.Mock).mockReturnValue(true);
        Object.defineProperty(process, 'platform', { value: originalPlatform });
      }
    });
    it('getMinGitCmdDirIfExists returns null on non-win32 platforms', () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux' });
      try {
        expect(getMinGitCmdDirIfExists()).toBeNull();
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform });
      }
    });
  });
  describe('getBinaryExecutionEnv', () => {
    it('should return MISE isolation env pointing to runtime bin/mise', () => {
      const env = getBinaryExecutionEnv();
      expect(env.MISE_DATA_DIR).toBe(join(RUNTIME_BIN, 'mise'));
      expect(env.MISE_SHIMS_DIR).toBe(join(RUNTIME_BIN, 'mise', 'shims'));
      expect(env.MISE_YES).toBe('1');
      expect(env.MISE_NO_ANALYTICS).toBe('1');
      expect(env.MISE_EXPERIMENTAL).toBe('1');
    });
  });
  describe('getBinaryIsolatedHomeEnv', () => {
    it('should redirect HOME/XDG into mise data dir', () => {
      const env = getBinaryIsolatedHomeEnv();
      expect(env.HOME).toBe(join(RUNTIME_BIN, 'mise', 'home'));
      expect(env.XDG_CONFIG_HOME).toBe(join(RUNTIME_BIN, 'mise', 'xdg', 'config'));
      expect(env.XDG_CACHE_HOME).toBe(join(RUNTIME_BIN, 'mise', 'xdg', 'cache'));
      expect(env.XDG_STATE_HOME).toBe(join(RUNTIME_BIN, 'mise', 'xdg', 'state'));
    });
    it('should relocate LOCALAPPDATA/APPDATA on win32', () => {
      const env = getBinaryIsolatedHomeEnv();
      if (process.platform === 'win32') {
        expect(env.LOCALAPPDATA).toBe(join(RUNTIME_BIN, 'mise', 'localappdata'));
        expect(env.APPDATA).toBe(join(RUNTIME_BIN, 'mise', 'appdata'));
      } else {
        expect(env.LOCALAPPDATA).toBeUndefined();
        expect(env.APPDATA).toBeUndefined();
      }
    });
  });
  describe('dedupePathSegments', () => {
    it('should remove duplicate paths', () => {
      const SEP = delimiter;
      const result = dedupePathSegments('/usr/bin' + SEP + '/usr/local/bin' + SEP + '/usr/bin');
      const segments = result.split(SEP);
      expect(segments).toHaveLength(2);
      expect(segments[0]).toBe('/usr/bin');
      expect(segments[1]).toBe('/usr/local/bin');
    });
    it('should handle single path', () => {
      expect(dedupePathSegments('/usr/bin')).toBe('/usr/bin');
    });
    it('should handle empty string', () => {
      expect(dedupePathSegments('')).toBe('');
    });
  });
  describe('mergeBinaryExecutionEnv', () => {
    it('should prepend search dirs to existing PATH', () => {
      const SEP = delimiter;
      const existingPath = '/usr/bin' + SEP + '/usr/local/bin';
      const merged = mergeBinaryExecutionEnv(existingPath);
      const segments = merged.split(SEP);
      expect(segments[0]).toBe(join(RUNTIME_BIN, 'mise', 'shims'));
      expect(segments[1]).toBe(RUNTIME_BIN);
    });
  });
  describe('getBinaryEnv', () => {
    it('should return PATH with binary dirs merged', () => {
      const env = getBinaryEnv();
      expect(env.PATH).toBeDefined();
      expect(env.PATH).toContain(RUNTIME_BIN);
      expect(env.PATH).toContain(join(RUNTIME_BIN, 'mise', 'shims'));
    });
  });
});