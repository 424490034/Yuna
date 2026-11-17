/**
 * @jest-environment node
 */
// info SSH 跳板参数合并单元测试：配置透传、显式优先、端口接管、注入防护、无配置零变化
import { createEmptySshConfigDirectives, type SshConfigDirectives } from '../sshConfigCore';
import {
  mergeSshConnectionConfig,
  sanitizeSshOptionValue,
} from '../sshJumpArgsCore';

/** 构造指令集 */
function directives(partial: Partial<SshConfigDirectives>): SshConfigDirectives {
  return { ...createEmptySshConfigDirectives(), ...partial };
}

describe('SSH 跳板参数合并', () => {
  it('无配置时保持显式参数不变', () => {
    const merged = mergeSshConnectionConfig({
      explicit: {
        proxyCommand: 'nc %h %p',
        proxyJump: 'bastion',
        user: 'deploy',
        port: 2222,
        identityFiles: ['~/.ssh/id_ed25519'],
      },
    });
    expect(merged).toEqual({
      proxyCommand: 'nc %h %p',
      proxyJump: 'bastion',
      user: 'deploy',
      port: 2222,
      identityFiles: ['~/.ssh/id_ed25519'],
    });
  });

  it('空配置不改变默认连接参数', () => {
    const merged = mergeSshConnectionConfig({ config: createEmptySshConfigDirectives() });
    expect(merged).toEqual({ proxyCommand: undefined, proxyJump: undefined, user: undefined, port: undefined, identityFiles: [] });
  });

  it('配置提供跳板、用户、端口与身份文件时透传', () => {
    const merged = mergeSshConnectionConfig({
      config: directives({
        proxyJump: 'jump@bastion:2200',
        proxyCommand: 'ssh -W %h:%p bastion',
        user: 'cfg-user',
        port: 2201,
        identityFile: ['~/.ssh/cfg_key'],
      }),
    });
    expect(merged.proxyJump).toBe('jump@bastion:2200');
    expect(merged.proxyCommand).toBe('ssh -W %h:%p bastion');
    expect(merged.user).toBe('cfg-user');
    expect(merged.port).toBe(2201);
    expect(merged.identityFiles).toEqual(['~/.ssh/cfg_key']);
  });

  it('显式代理配置优先于 ssh_config', () => {
    const merged = mergeSshConnectionConfig({
      config: directives({ proxyJump: 'cfg-jump', proxyCommand: 'cfg-command', user: 'cfg-user', port: 2201 }),
      explicit: { proxyJump: 'ui-jump', proxyCommand: 'ui-command', user: 'ui-user', port: 2222 },
    });
    expect(merged.proxyJump).toBe('ui-jump');
    expect(merged.proxyCommand).toBe('ui-command');
    expect(merged.user).toBe('ui-user');
    expect(merged.port).toBe(2222);
  });

  it('显式端口 22 视为默认值，允许 ssh_config 端口接管', () => {
    const merged = mergeSshConnectionConfig({
      config: directives({ port: 2201 }),
      explicit: { port: 22 },
    });
    expect(merged.port).toBe(2201);
  });

  it('proxyJump 为 none 时视为禁用', () => {
    const merged = mergeSshConnectionConfig({ config: directives({ proxyJump: 'none' }) });
    expect(merged.proxyJump).toBeUndefined();
  });

  it('拒绝选项注入与控制字符', () => {
    expect(sanitizeSshOptionValue('-oProxyCommand=evil')).toBeUndefined();
    expect(sanitizeSshOptionValue('bastion\nProxyCommand=evil')).toBeUndefined();
    const merged = mergeSshConnectionConfig({
      config: directives({
        proxyJump: '-oProxyCommand=evil',
        user: 'bad\nuser',
        identityFile: ['-i', 'ok_key', 'bad\u0000key'],
      }),
    });
    expect(merged.proxyJump).toBeUndefined();
    expect(merged.user).toBeUndefined();
    expect(merged.identityFiles).toEqual(['ok_key']);
  });

  it('身份文件显式列表优先，空列表回退配置', () => {
    const explicitWins = mergeSshConnectionConfig({
      config: directives({ identityFile: ['cfg_key'] }),
      explicit: { identityFiles: ['ui_key'] },
    });
    expect(explicitWins.identityFiles).toEqual(['ui_key']);
    const fallback = mergeSshConnectionConfig({
      config: directives({ identityFile: ['cfg_key'] }),
      explicit: { identityFiles: [] },
    });
    expect(fallback.identityFiles).toEqual(['cfg_key']);
  });
});
