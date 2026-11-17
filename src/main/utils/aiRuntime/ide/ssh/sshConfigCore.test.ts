/**
 * SSH 配置解析测试 — 合并优先级 / 通配与否定 / Include / 指令解析。
 */
import * as path from 'node:path';

import {
  createEmptySshConfigDirectives,
  matchHostPatterns,
  resolveSshHostConfig,
} from './sshConfigCore';
import { loadSshConfig, parseSshConfigText } from './sshConfigLoaderCore';

/** 测试主目录 */
const HOME = path.resolve('/home/tester');

/** 用户配置路径 */
const USER_CONFIG = path.join(HOME, '.ssh', 'config');

describe('SSH 配置解析核心', () => {
  it('首值生效：靠前匹配块优先，靠后块只补缺', () => {
    const config = parseSshConfigText(`
Host prod
  User deploy
  Port 2222
  IdentityFile ~/.ssh/id_prod
Host *
  User fallback
  Port 22
  IdentityFile ~/.ssh/id_default
`);
    const prod = resolveSshHostConfig(config, 'prod');
    expect(prod.user).toBe('deploy');
    expect(prod.port).toBe(2222);
    expect(prod.identityFile).toEqual(['~/.ssh/id_prod', '~/.ssh/id_default']);

    const other = resolveSshHostConfig(config, 'other');
    expect(other.user).toBe('fallback');
    expect(other.port).toBe(22);
    expect(other.identityFile).toEqual(['~/.ssh/id_default']);
  });

  it('通配与否定模式按 OpenSSH 规则匹配', () => {
    expect(matchHostPatterns(['web-*'], 'WEB-APP')).toBe(true);
    expect(matchHostPatterns(['web-*'], 'db-01')).toBe(false);
    expect(matchHostPatterns(['web-*', '!web-db'], 'web-db')).toBe(false);
    expect(matchHostPatterns(['!bastion', '*'], 'bastion')).toBe(false);
    expect(matchHostPatterns(['!bastion', '*'], 'db-01')).toBe(true);
    expect(matchHostPatterns(['!*'], 'anything')).toBe(false);
  });

  it('否定模式排除对应主机的整块指令', () => {
    const config = parseSshConfigText(`
Host web-* !web-db
  User web
Host !bastion *
  Port 2200
`);
    expect(resolveSshHostConfig(config, 'web-app').user).toBe('web');
    expect(resolveSshHostConfig(config, 'web-db').user).toBeUndefined();
    expect(resolveSshHostConfig(config, 'web-db').port).toBe(2200);
    expect(resolveSshHostConfig(config, 'bastion').port).toBeUndefined();
  });

  it('支持等号、引号值与行尾注释', () => {
    const config = parseSshConfigText(`
Host "prod box"
  User = deploy # 行尾注释
  ProxyCommand=ssh -W %h:%p jump
  ProxyJump jump@bastion:22
  ControlMaster auto
  ControlPath ~/.ssh/cm-%C
  ControlPersist 300
  IdentityFile "~/.ssh/my key"
`);
    expect(config.blocks[0].patterns).toEqual(['prod box']);
    const resolved = resolveSshHostConfig(config, 'prod box');
    expect(resolved.user).toBe('deploy');
    expect(resolved.proxyCommand).toBe('ssh -W %h:%p jump');
    expect(resolved.proxyJump).toBe('jump@bastion:22');
    expect(resolved.controlMaster).toBe('auto');
    expect(resolved.controlPath).toBe('~/.ssh/cm-%C');
    expect(resolved.controlPersist).toBe('300');
    expect(resolved.identityFile).toEqual(['~/.ssh/my key']);
  });

  it('Include 展开生效，缺失文件只记录告警', () => {
    const includeDir = path.join(HOME, '.ssh', 'config.d');
    const prodFile = path.join(includeDir, 'prod.conf');
    const files: Record<string, string> = {
      [USER_CONFIG]: 'Include config.d/*.conf\nInclude missing.conf\nHost *\n  User fallback\n',
      [prodFile]: 'Host prod\n  User deploy\n  Port 2200\n',
    };
    const loaded = loadSshConfig({
      home: HOME,
      includeSystem: false,
      readFile: (absPath) => files[absPath] ?? null,
      expandGlob: (absPattern) => (absPattern.includes('config.d') ? [prodFile] : []),
    });
    const prod = resolveSshHostConfig(loaded, 'prod');
    expect(prod.user).toBe('deploy');
    expect(prod.port).toBe(2200);
    expect(loaded.warnings.some((warning) => warning.includes('missing.conf'))).toBe(true);
  });

  it('用户配置先于系统配置，系统配置只补缺', () => {
    const systemPath = path.join(path.resolve('/etc/ssh'), 'ssh_config');
    const files: Record<string, string> = {
      [USER_CONFIG]: 'Host shared\n  User from-user\n',
      [systemPath]: 'Host shared\n  User from-system\n  Port 22\n',
    };
    const loaded = loadSshConfig({
      home: HOME,
      systemConfigPath: systemPath,
      readFile: (absPath) => files[absPath] ?? null,
      expandGlob: () => [],
    });
    const shared = resolveSshHostConfig(loaded, 'shared');
    expect(shared.user).toBe('from-user');
    expect(shared.port).toBe(22);
  });

  it('空指令集可安全参与合并', () => {
    const empty = createEmptySshConfigDirectives();
    expect(empty.identityFile).toEqual([]);
    const config = parseSshConfigText('Host *\n  User fallback\n');
    expect(resolveSshHostConfig(config, 'any').user).toBe('fallback');
  });
});
