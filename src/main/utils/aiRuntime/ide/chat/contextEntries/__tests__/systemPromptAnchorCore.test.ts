/**
 * systemPromptAnchorCore 测试：同轮重试 system 前缀字节冻结。
 */

import {
  createSystemPromptPrefixAnchor,
  isSameSystemPromptPrefixAnchor,
  readAnchoredBaseLayout,
  resolveSystemPromptPrefixAnchor,
} from '../systemPromptAnchorCore';
import { buildRequestSnapshot } from '../../prefixDumpCore';

/** 测试用基座布局 */
function makeBase(text: string) {
  return {
    staticText: text,
    projectText: '',
    blocks: [{ bucket: 'static' as const, id: 'base', text }],
  };
}

describe('systemPromptAnchorCore 前缀冻结', () => {
  it('重入轮复用首次锚点，不回退到新算基座', () => {
    const anchor = createSystemPromptPrefixAnchor({
      base: makeBase('PRIMARY'),
      stableAppend: 'RULES',
      contextWindowTokens: 200000,
      maxOutputTokens: 8192,
    });
    const fresh = createSystemPromptPrefixAnchor({
      base: makeBase('FALLBACK'),
      stableAppend: 'RULES',
      contextWindowTokens: 128000,
      maxOutputTokens: 8192,
    });
    const effective = resolveSystemPromptPrefixAnchor(fresh, anchor);
    expect(effective.baseStaticText).toBe('PRIMARY');
    expect(effective.contextWindowTokens).toBe(200000);
    expect(isSameSystemPromptPrefixAnchor(effective, anchor)).toBe(true);
  });

  it('分块复制后修改新算布局不污染冻结锚点', () => {
    const base = makeBase('BASE');
    const anchor = createSystemPromptPrefixAnchor({ base, stableAppend: 'S' });
    base.blocks[0].text = 'MUTATED';
    const restored = readAnchoredBaseLayout(anchor);
    restored.blocks[0].text = 'RESTORED-MUTATION';
    expect(anchor.baseBlocks[0].text).toBe('BASE');
  });

  it('锚点文本与工具段分离：重试前缀一致而工具段可变化', () => {
    const anchor = createSystemPromptPrefixAnchor({
      base: makeBase('SYSTEM-PREFIX'),
      stableAppend: 'STABLE-RULES',
    });
    const system = `${anchor.baseStaticText}\n\n${anchor.stableAppend}`;
    const toolsBefore = [{ name: 'read', description: 'R' }];
    const toolsAfter = [
      { name: 'read', description: 'R' },
      { name: 'mcp__fs__read_file', description: 'MCP' },
    ];
    const snapshot = (
      tools: unknown[],
    ): ReturnType<typeof buildRequestSnapshot> =>
      buildRequestSnapshot({
        meta: { threadId: 't', seq: 1, label: 'retry', modelId: 'm', ts: 1 },
        tools: Object.fromEntries(
          tools.map((tool) => [(tool as { name: string }).name, tool]),
        ),
        system,
        messages: [],
        params: {},
      });
    const before = snapshot(toolsBefore);
    const after = snapshot(toolsAfter);
    expect(before.hashes.system).toBe(after.hashes.system);
    expect(before.hashes.tools).not.toBe(after.hashes.tools);
  });
});
