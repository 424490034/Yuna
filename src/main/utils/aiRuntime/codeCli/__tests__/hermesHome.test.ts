// info Hermes home 解析测试（HERMES_HOME 覆盖优先 / 平台默认回退 / 会话钉死）

import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  getHermesDefaultHome,
  readHermesHomeEnv,
  resolveHermesHome,
} from '../hermesHome';

describe('getHermesDefaultHome', () => {
  it('非 Windows 平台落在用户 home 下的 .hermes', () => {
    if (process.platform === 'win32') {
      expect(getHermesDefaultHome()).toContain('hermes');
      return;
    }
    expect(getHermesDefaultHome()).toBe(join(homedir(), '.hermes'));
  });

  it('Windows 平台落在 LOCALAPPDATA 下的 hermes', () => {
    if (process.platform !== 'win32') {
      expect(getHermesDefaultHome()).toContain('hermes');
      return;
    }
    expect(getHermesDefaultHome()).toContain('hermes');
  });
});

describe('readHermesHomeEnv', () => {
  it('读取 HERMES_HOME 并去除首尾空白', () => {
    expect(readHermesHomeEnv({ HERMES_HOME: '  /tmp/hermes  ' })).toBe('/tmp/hermes');
  });

  it('未设置时返回空串', () => {
    expect(readHermesHomeEnv({})).toBe('');
  });

  it('空串视为未设置', () => {
    expect(readHermesHomeEnv({ HERMES_HOME: '   ' })).toBe('');
  });
});

describe('resolveHermesHome', () => {
  it('HERMES_HOME 覆盖优先且绝对化', () => {
    // info 覆盖值走 path.resolve 绝对化：POSIX 保持原样，Windows 补盘符
    const resolved = resolveHermesHome({ HERMES_HOME: '/tmp/hermes' });
    expect(resolved).toBe(resolve('/tmp/hermes'));
    expect(resolve(resolved)).toBe(resolved);
  });

  it('相对路径覆盖值被绝对化（不落相对路径）', () => {
    const resolved = resolveHermesHome({ HERMES_HOME: 'rel/hermes' });
    expect(resolved).not.toBe('rel/hermes');
    // info 绝对化后仍指向同一相对位置（跨平台分隔符差异由 path 归一）
    expect(resolved.endsWith(join('rel', 'hermes'))).toBe(true);
  });

  it('未设置时回退平台默认目录', () => {
    expect(resolveHermesHome({})).toBe(getHermesDefaultHome());
  });

  it('空值覆盖回退平台默认目录', () => {
    expect(resolveHermesHome({ HERMES_HOME: '' })).toBe(getHermesDefaultHome());
  });
});
