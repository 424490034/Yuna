// info launch-policy 测试：codex 沙盒（普通/全访问 + Windows 非提权）+ 非 codex 不动 + runtime env

import { applyLaunchPolicy } from '../launch-policy';
import { CodeCli } from '../../../../shared/types/codeCli';

describe('applyLaunchPolicy', () => {
  // info codex 环境继承参数固定前置
  const CODEX_ENV_ARGS = [
    '-c',
    'shell_environment_policy.inherit=all',
    '-c',
    'shell_environment_policy.include_only=[]',
  ];

  it('codex 普通模式追加环境继承 + workspace-write 沙盒', () => {
    const spec = applyLaunchPolicy({ args: [], env: {} }, { cliId: CodeCli.OPENAI_CODEX, mode: 'default' });
    expect(spec.args).toEqual([...CODEX_ENV_ARGS, '-c', 'sandbox_mode="workspace-write"']);
  });

  it('codex 全访问模式追加环境继承 + danger-full-access 与 Windows 非提权沙盒', () => {
    const spec = applyLaunchPolicy({ args: [], env: {} }, { cliId: CodeCli.OPENAI_CODEX, mode: 'agent-full-access' });
    expect(spec.args).toEqual([
      ...CODEX_ENV_ARGS,
      '-c',
      'sandbox_mode="danger-full-access"',
      '-c',
      'windows.sandbox="unelevated"',
    ]);
  });

  it('codex yolo 别名归一为全访问（danger-full-access）', () => {
    const spec = applyLaunchPolicy({ args: [], env: {} }, { cliId: CodeCli.OPENAI_CODEX, mode: 'yolo' });
    expect(spec.args).toEqual([
      ...CODEX_ENV_ARGS,
      '-c',
      'sandbox_mode="danger-full-access"',
      '-c',
      'windows.sandbox="unelevated"',
    ]);
  });

  it('非 codex CLI 不追加沙盒参数', () => {
    const spec = applyLaunchPolicy({ args: ['acp'], env: {} }, { cliId: CodeCli.KIMI_CODE, mode: 'yolo' });
    expect(spec.args).toEqual(['acp']);
  });

  it('runtime env 追加', () => {
    const spec = applyLaunchPolicy(
      { args: [], env: { A: '1' } },
      { cliId: CodeCli.KIMI_CODE, runtimeEnv: { B: '2' } },
    );
    expect(spec.env).toEqual({ A: '1', B: '2' });
  });
});
