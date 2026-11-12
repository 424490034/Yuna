/**
 * delegationBiasPrompt — 委派档位提示词语义单测
 *
 * 校验 balanced 处于 eager 与 gated 之间：存在独立提示词、与 eager/restrained 文本不同，
 * 且不包含主动推动措辞；gated 保持零注入。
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

  it('balanced 建议并行探索但不主动推动，也不把未委派视为缺陷', () => {
    const balanced = getBuiltinPrompt('delegation.balanced')?.defaultText ?? '';
    expect(balanced).toContain('均衡档');
    expect(balanced).toContain('建议');
    expect(balanced).toContain('并行');
    expect(balanced).toContain('不主动推动');
    expect(balanced).toContain('不把未委派视为缺陷');
    expect(balanced).not.toContain('应主动拆分并通过 TaskCreate 派发');
  });

  it('eager 保持主动拆分派发语义', () => {
    const eager = getBuiltinPrompt('delegation.eager')?.defaultText ?? '';
    expect(eager).toContain('主动拆分');
  });

  it('gated 默认档不提供提示词（零注入）', () => {
    expect(getBuiltinPrompt('delegation.gated')).toBeNull();
  });
});
