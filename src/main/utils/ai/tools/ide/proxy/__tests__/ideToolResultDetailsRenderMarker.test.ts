/** IDE 代理结果的模型文本不含渲染尾注（新旁路通道契约）。 */

import { readToolRenderDetails } from '../../../../../../../shared/ide/toolRenderDetails';
import { appendIdeToolDetailsSuffix } from '../ideToolResultDetails';

describe('appendIdeToolDetailsSuffix 模型文本', () => {
  it('edit 的 checkoutNotice 不进入模型文本，也不生成尾注', () => {
    const text = appendIdeToolDetailsSuffix('Updated src/a.ts', 'edit', {
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
    expect(text).toBe('Updated src/a.ts');
    expect(readToolRenderDetails(text)).toBeNull();
  });

  it('bash 的 access/changes 不进入模型文本，也不生成尾注', () => {
    const text = appendIdeToolDetailsSuffix('ran build', 'bash', {
      access: 'execute',
      changes: [
        {
          tool: 'write',
          args: { path: 'src/a.ts', content: 'a\nb' },
          inner: { resolvedPath: 'src/a.ts' },
        },
      ],
    });
    expect(text).toBe('ran build');
    expect(readToolRenderDetails(text)).toBeNull();
  });

  it('模型可读的截断提示仍保留', () => {
    const text = appendIdeToolDetailsSuffix('body', 'read', {
      truncation: { truncated: true, totalLines: 120, outputLines: 100 },
    });
    expect(text).toContain('[read truncated');
    expect(readToolRenderDetails(text)).toBeNull();
  });

  it('details 无相关字段时原样返回', () => {
    expect(appendIdeToolDetailsSuffix('ok', 'read', { exitCode: 0 })).toBe('ok');
  });

  it('bash 结构化 trace 的目录切换/errexit/信号进入模型尾注', () => {
    const text = appendIdeToolDetailsSuffix('ran', 'bash', {
      exitCode: 0,
      trace: {
        exited: { by: 'signal', code: null, signal: 'SIGTERM' },
        errexit: true,
        movedCwd: { from: '/repo/a', to: '/repo/b' },
      },
    });
    expect(text).toContain('[bash:');
    expect(text).toContain('cwd moved /repo/a -> /repo/b');
    expect(text).toContain('set -e ended the run');
    expect(text).toContain('ended by signal SIGTERM');
    expect(readToolRenderDetails(text)).toBeNull();
  });

  it('bash 非 trace 形状的 details 不产生额外尾注', () => {
    expect(
      appendIdeToolDetailsSuffix('ok', 'bash', {
        exitCode: 0,
        trace: { v: 1, seq: 1, t_ns: 0, script: 'echo ok', units: [] },
      }),
    ).toBe('ok');
  });
});
