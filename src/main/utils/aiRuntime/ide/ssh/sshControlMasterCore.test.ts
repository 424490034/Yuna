/**
 * SSH 连接复用参数生成测试 — 平台降级 / 配置与用户接管 / 冲突回退 / 通道生成。
 */
import * as path from 'node:path';

import {
  hasSshControlIntent,
  buildSshControlArgs,
  supportsSshControlMaster,
} from './sshControlMasterCore';
import { createEmptySshConfigDirectives, type SshConfigDirectives } from './sshConfigCore';

/** 测试主目录 */
const HOME = path.resolve('/home/tester');

/** 构造指令集 */
function directives(partial: Partial<SshConfigDirectives>): SshConfigDirectives {
  return { ...createEmptySshConfigDirectives(), ...partial };
}

describe('SSH 连接复用参数生成', () => {
  it('Windows 平台优雅降级', () => {
    expect(supportsSshControlMaster('win32')).toBe(false);
    expect(buildSshControlArgs({ home: HOME, platform: 'win32' })).toEqual({
      mode: 'disabled',
      args: [],
      reason: 'platform',
    });
  });

  it('未声明配置时生成自建控制通道', () => {
    const plan = buildSshControlArgs({ home: HOME, platform: 'linux' });
    expect(plan.mode).toBe('omp');
    expect(plan.args).toContain('ControlMaster=auto');
    expect(plan.args).toContain('ControlPersist=600');
    expect(plan.args.some((arg) => arg.startsWith('ControlPath=') && arg.endsWith('%C.sock'))).toBe(true);
    expect(plan.controlDir).toBe(path.join(HOME, '.ssh', 'yuna-control'));
  });

  it('配置显式禁用时回退', () => {
    const plan = buildSshControlArgs({
      home: HOME,
      platform: 'linux',
      config: directives({ controlMaster: 'no' }),
    });
    expect(plan.mode).toBe('disabled');
    expect(plan.reason).toBe('config-disabled');
    expect(plan.args).toEqual([]);
  });

  it('用户参数已配置 ControlMaster 时不重复注入', () => {
    const variants = [
      ['-o', 'ControlMaster=no'],
      ['-oControlMaster=yes'],
      ['-o=ControlMaster=auto'],
    ];
    for (const extraArgs of variants) {
      const plan = buildSshControlArgs({ home: HOME, platform: 'linux', extraArgs });
      expect(plan.mode).toBe('disabled');
      expect(plan.reason).toBe('user-override');
    }
  });

  it('存在端口转发时禁用复用', () => {
    const plan = buildSshControlArgs({ home: HOME, platform: 'linux', hasPortForwarding: true });
    expect(plan.reason).toBe('forwarding-conflict');
    expect(plan.args).toEqual([]);
  });

  it('配置已声明 ControlPath 时沿用配置通道', () => {
    const plan = buildSshControlArgs({
      home: HOME,
      platform: 'linux',
      config: directives({ controlMaster: 'auto', controlPath: '/tmp/cm-%C' }),
    });
    expect(plan.mode).toBe('config');
    expect(plan.args).toEqual([]);
    expect(plan.controlPath).toBe('/tmp/cm-%C');
  });

  it('配置只有 ControlPath 时补 ControlMaster', () => {
    const plan = buildSshControlArgs({
      home: HOME,
      platform: 'linux',
      config: directives({ controlPath: '/tmp/cm-%C' }),
    });
    expect(plan.mode).toBe('config');
    expect(plan.args).toEqual(['-o', 'ControlMaster=auto']);
    expect(plan.controlPath).toBe('/tmp/cm-%C');
  });

  it('沿用配置 ControlPersist', () => {
    const plan = buildSshControlArgs({
      home: HOME,
      platform: 'linux',
      config: directives({ controlPersist: '120' }),
    });
    expect(plan.args).toContain('ControlPersist=120');
  });

  it('控制目录超出套接字预算时回退', () => {
    const longDir = `/${'a'.repeat(200)}`;
    const plan = buildSshControlArgs({ home: HOME, platform: 'linux', controlDir: longDir });
    expect(plan.mode).toBe('disabled');
    expect(plan.reason).toBe('control-path-too-long');
  });

  it('仅在有复用意图时启用', () => {
    expect(hasSshControlIntent(undefined)).toBe(false);
    expect(hasSshControlIntent(directives({}))).toBe(false);
    expect(hasSshControlIntent(directives({ controlMaster: 'no' }))).toBe(false);
    expect(hasSshControlIntent(directives({ controlMaster: 'auto' }))).toBe(true);
    expect(hasSshControlIntent(directives({ controlPath: '/tmp/cm-%C' }))).toBe(true);
  });
});
