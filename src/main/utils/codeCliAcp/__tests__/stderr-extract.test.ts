// info stderr-extract 测试：未安装/认证/权限/通用分类 + 无信息回 null

import { extractStderrError } from '../stderr-extract';

describe('extractStderrError', () => {
  it('未安装特征分类为 not_installed', () => {
    expect(extractStderrError('sh: 1: kimi: command not found')?.kind).toBe('not_installed');
    expect(extractStderrError("'kimi' is not recognized as an internal or external command")?.kind).toBe(
      'not_installed',
    );
  });

  it('认证特征分类为 auth_required', () => {
    expect(extractStderrError('Error: Authentication required')?.kind).toBe('auth_required');
  });

  it('权限特征分类为 agent_internal', () => {
    expect(extractStderrError('EACCES: permission denied, open /x')?.kind).toBe('agent_internal');
  });

  it('取最后一条非空行', () => {
    const info = extractStderrError('info: starting\n\n  Authentication required  ');
    expect(info?.message).toBe('Authentication required');
  });

  it('无有效信息返回 null', () => {
    expect(extractStderrError('')).toBeNull();
    expect(extractStderrError('\n  \n')).toBeNull();
    expect(extractStderrError('some random log line')).toBeNull();
  });
});
