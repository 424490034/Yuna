// info 设置命令值规格：前缀识别 / 分词 / 白名单 / 安全拒绝
import {
  allowedSettingCommands,
  isCommandSettingValue,
  parseSettingCommand,
  tokenizeSettingCommand,
} from './settingsCommandSpecCore';

describe('settingsCommandSpecCore', () => {
  it('识别 ! 前缀命令值', () => {
    expect(isCommandSettingValue('!op read item')).toBe(true);
    expect(isCommandSettingValue(' op read item')).toBe(false);
    expect(isCommandSettingValue('literal')).toBe(false);
    expect(isCommandSettingValue(undefined)).toBe(false);
  });

  it('分词支持单引号、双引号与转义', () => {
    expect(tokenizeSettingCommand(`op read "op://Vault/My Item/field"`)).toEqual([
      'op',
      'read',
      'op://Vault/My Item/field',
    ]);
    expect(tokenizeSettingCommand(`pass show 'work mail'`)).toEqual(['pass', 'show', 'work mail']);
    expect(tokenizeSettingCommand('secret-tool lookup key value\\ with\\ space')).toEqual([
      'secret-tool',
      'lookup',
      'key',
      'value with space',
    ]);
  });

  it('拒绝 shell 操作符与未闭合引号', () => {
    expect(() => tokenizeSettingCommand('op read x; rm -rf y')).toThrow(/shell operator/);
    expect(() => tokenizeSettingCommand('op read "x')).toThrow(/unclosed quote/);
    expect(() => tokenizeSettingCommand('op read x && y')).toThrow(/shell operator/);
  });

  it('解析合法命令为可执行名 + 参数', () => {
    expect(parseSettingCommand('!op read "op://Vault/Item/field"')).toEqual({
      command: 'op',
      args: ['read', 'op://Vault/Item/field'],
    });
    expect(parseSettingCommand('!security find-generic-password -s svc -w')).toEqual({
      command: 'security',
      args: ['find-generic-password', '-s', 'svc', '-w'],
    });
  });

  it('拒绝白名单外命令、路径与脚本解释器', () => {
    expect(() => parseSettingCommand('!rm -rf /')).toThrow(/command not allowed/);
    expect(() => parseSettingCommand('!/usr/bin/op read x')).toThrow(/command path not allowed/);
    expect(() => parseSettingCommand('!powershell -c whoami')).toThrow(/command not allowed/);
    expect(() => parseSettingCommand('!tool.ps1 -x')).toThrow(/command type not allowed/);
    expect(() => parseSettingCommand('!node -e 1')).toThrow(/command not allowed/);
  });

  it('拒绝空命令与多行命令', () => {
    expect(() => parseSettingCommand('!')).toThrow(/empty/);
    expect(() => parseSettingCommand('!op read x\nrm y')).toThrow(/single line/);
  });

  it('白名单只包含受控 CLI（不含 shell 与解释器）', () => {
    const commands = allowedSettingCommands();
    expect(commands).toContain('op');
    expect(commands).toContain('pass');
    expect(commands).not.toContain('sh');
    expect(commands).not.toContain('powershell');
    expect(commands).not.toContain('node');
  });
});
