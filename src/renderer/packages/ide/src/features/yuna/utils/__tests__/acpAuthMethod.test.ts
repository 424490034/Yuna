// info acpAuthMethod 测试：terminal-auth / env_var / unknown 分类

import { classifyAuthMethod, isTerminalAuth } from '../../../../../../agent-chat/src/utils/acpAuthMethod';

describe('classifyAuthMethod', () => {
  it('_meta.terminal-auth 判定为 terminal', () => {
    expect(classifyAuthMethod({ _meta: { 'terminal-auth': { command: 'kimi', args: ['login'] } } })).toBe('terminal');
    expect(isTerminalAuth({ _meta: { 'terminal-auth': {} } })).toBe(true);
  });

  it('type=env_var 或含 vars 判定为 env_var', () => {
    expect(classifyAuthMethod({ type: 'env_var' })).toBe('env_var');
    expect(classifyAuthMethod({ vars: [{ name: 'QODER_PERSONAL_ACCESS_TOKEN' }] })).toBe('env_var');
  });

  it('其他判定为 unknown', () => {
    expect(classifyAuthMethod({})).toBe('unknown');
    expect(classifyAuthMethod({ type: 'oauth' })).toBe('unknown');
  });
});
