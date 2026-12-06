/**
 * delegationBiasPrompt — 委派档位提示词语义单测
 *
 * 校验 balanced 处于 eager 与 gated 之间：存在独立提示词、与 eager/restrained 文本不同，
 * balanced 采用委派优先语义且要求先划定范围；eager 采用默认委派并给出例外；gated 保持零注入。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  getBuiltinPrompt,
  scanBuiltinPromptCatalogFromDir,
} from '../builtinPromptCatalog';

/** 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts） */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

describe('委派档位提示词语义', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('balanced 提示词存在且与 eager、restrained 均不同', () => {
    const eager = getBuiltinPrompt('delegation.eager')?.defaultText ?? '';
    const balanced = getBuiltinPrompt('delegation.balanced')?.defaultText ?? '';
    const restrained = getBuiltinPrompt('delegation.restrained')?.defaultText ?? '';
    expect(balanced).not.toBe('');
    expect(balanced).not.toBe(eager);
    expect(balanced).not.toBe(restrained);
  });

  it('balanced 采用委派优先语义且要求先划定范围', () => {
    const balanced = getBuiltinPrompt('delegation.balanced')?.defaultText ?? '';
    expect(balanced).toContain('均衡档');
    expect(balanced).toContain('委派优先');
    expect(balanced).toContain('SHOULD');
    expect(balanced).toContain('并行');
    expect(balanced).toContain('不得在划定范围前先派子代理');
  });

  it('eager 采用默认委派并给出例外', () => {
    const eager = getBuiltinPrompt('delegation.eager')?.defaultText ?? '';
    expect(eager).toContain('主动档');
    expect(eager).toContain('MUST');
    expect(eager).toContain('例外');
  });

  it('gated 默认档不提供提示词（零注入）', () => {
    expect(getBuiltinPrompt('delegation.gated')).toBeNull();
  });
});
