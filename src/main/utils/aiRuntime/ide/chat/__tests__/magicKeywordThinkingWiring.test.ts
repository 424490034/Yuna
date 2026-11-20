/**
 * @jest-environment node
 */
// info 魔法关键词思考档位接线测试：ideChatService 无法在 jest 直接加载，
// info 接线契约走源码断言（同 stableKnowledgeSettingsWiring.test.ts 范式）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时报错便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('chillax 思考档位联动接线', () => {
  it('轮次请求前按末条用户文本解析关键词档位', () => {
    const resolveIdx = indexOfOrThrow('resolveMagicKeywordThinkingLevel({');
    const block = chatServiceSource.slice(resolveIdx, resolveIdx + 400);
    expect(block).toContain('level: resolution.thinkingLevel');
    expect(block).toContain('keywords: detectMagicKeywords(lastUserText)');
  });

  it('档位解析先于 auto-thinking 分类（auto 已降到 low 后不再分类）', () => {
    const resolveIdx = indexOfOrThrow('resolveMagicKeywordThinkingLevel({');
    const classifyIdx = indexOfOrThrow("if (effectiveThinkingLevel === 'auto' && lastUserText.trim())");
    expect(resolveIdx).toBeLessThan(classifyIdx);
    const block = chatServiceSource.slice(resolveIdx, classifyIdx);
    expect(block).toContain('let effectiveThinkingLevel: IdeThinkingLevel = magicThinking.level');
  });

  it('chillax 隐藏提示进入轮次上下文（含无工作区回退路径）', () => {
    const noticeIdx = indexOfOrThrow('renderMagicKeywordNotice(detectMagicKeywords(userText))');
    expect(noticeIdx).toBeGreaterThanOrEqual(0);
    expect(chatServiceSource).toContain(
      'const magicKeywordNotice = renderMagicKeywordNotice(detectMagicKeywords(lastUserText));',
    );
    expect(chatServiceSource).toContain(
      'turnContextBlocks: magicKeywordNotice ? [magicKeywordNotice] : [],',
    );
  });
});
