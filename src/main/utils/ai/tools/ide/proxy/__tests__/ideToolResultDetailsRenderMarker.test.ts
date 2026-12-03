/** IDE 代理结果的可渲染细节尾注透传测试。 */

import { readToolRenderDetails } from '../../../../../../../shared/ide/toolRenderDetails';
import { appendIdeToolDetailsSuffix } from '../ideToolResultDetails';

describe('appendIdeToolDetailsSuffix 渲染细节', () => {
  it('edit 的 checkoutNotice 编码为可解码尾注', () => {
    const text = appendIdeToolDetailsSuffix('Updated src/a.ts', 'edit', {
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
    expect(readToolRenderDetails(text)).toEqual({
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
  });

  it('bash 的 access/changes 编码为可解码尾注', () => {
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
    const details = readToolRenderDetails(text);
    expect(details?.access).toBe('execute');
    expect(details?.changes).toEqual([
      { path: 'src/a.ts', additions: 2, deletions: 0, newStr: 'a\nb', isNew: true },
    ]);
  });

  it('details 无相关字段时原样返回', () => {
    expect(appendIdeToolDetailsSuffix('ok', 'read', { exitCode: 0 })).toBe('ok');
  });
});
