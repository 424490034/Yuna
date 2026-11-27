/**
 * skillRoutingHintCore 单测
 * 覆盖：缓存键稳定性、preview 截断边界、合法性校验边界、压缩请求构建与提示词语义。
 */

import {
  HINT_MAX_CHARS,
  HINT_PREVIEW_MAX_CHARS,
  HINT_PROMPT_VERSION,
  buildCompressPrompt,
  buildHintKey,
  buildSkillHintRequest,
  buildUnusableHintKey,
  isValidHint,
  normalizeHintDescription,
  previewSkillHint,
  shouldCompressHint,
} from '../skillRoutingHintCore';
import { renderSkillsIndexBlock } from '../systemPromptGovernanceCore';

describe('buildHintKey 缓存键稳定性', () => {
  it('同输入恒同 key（sha256 确定性）', () => {
    const a = buildHintKey('demo', '一段描述文本');
    const b = buildHintKey('demo', '一段描述文本');
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('名称或描述不同则 key 不同', () => {
    expect(buildHintKey('a', 'desc')).not.toBe(buildHintKey('b', 'desc'));
    expect(buildHintKey('a', 'desc1')).not.toBe(buildHintKey('a', 'desc2'));
  });

  it('key 含提示词版本前缀参与哈希（版本递增整体失效语义）', () => {
    // info 同名同描述但语义换行不同：折行差异属于同一描述原文本，key 由原文本决定
    expect(buildHintKey('a', 'x\ny')).not.toBe(buildHintKey('a', 'x y'));
    // info 版本前缀改变必然改变哈希输入（以不同名字模拟校验参与性）
    const key = buildHintKey('demo', 'desc');
    expect(key).not.toBe(buildHintKey(HINT_PROMPT_VERSION, 'desc'));
  });
});

describe('previewSkillHint 截断', () => {
  it('短描述原样返回（折行归一）', () => {
    expect(previewSkillHint('短描述')).toBe('短描述');
    expect(previewSkillHint('多行\n描述\t文本')).toBe('多行 描述 文本');
  });

  it('恰在预算内原样返回', () => {
    const exact = 'a'.repeat(HINT_PREVIEW_MAX_CHARS);
    expect(previewSkillHint(exact)).toBe(exact);
  });

  it('长英文按词边界截断并附省略号', () => {
    const long = `${'word '.repeat(40)}tail`;
    const preview = previewSkillHint(long);
    expect(preview.endsWith('…')).toBe(true);
    expect(preview.length).toBeLessThanOrEqual(HINT_PREVIEW_MAX_CHARS);
    // info 词边界截断：正文以完整单词收尾（「word 」重复段最后一个完整词），无截半单词
    expect(preview.slice(0, -1)).toMatch(/word$/);
    expect(preview).not.toContain('tail');
  });

  it('长英文含完整句尾时优先句子截断（不加省略号）', () => {
    const sentence = `${'w'.repeat(45)}. `;
    const long = sentence + 'x'.repeat(200);
    const preview = previewSkillHint(long);
    expect(preview).toBe(sentence.trim());
    expect(preview.endsWith('…')).toBe(false);
  });

  it('CJK 无空格长描述按预算硬截并附省略号', () => {
    const cjk = '技'.repeat(300);
    const preview = previewSkillHint(cjk);
    expect(preview.endsWith('…')).toBe(true);
    expect(preview.length).toBe(HINT_PREVIEW_MAX_CHARS);
    expect(preview.slice(0, -1)).toBe('技'.repeat(HINT_PREVIEW_MAX_CHARS - 1));
  });

  it('空格位置过早（低于有效截断下限）时按预算硬截', () => {
    // info 首个空格出现在第 10 字符处（< MIN_CUT 40），不应采纳词边界
    const long = `${'abcdefghij '}${'x'.repeat(200)}`;
    const preview = previewSkillHint(long);
    expect(preview.endsWith('…')).toBe(true);
    expect(preview.length).toBe(HINT_PREVIEW_MAX_CHARS);
  });
});

describe('isValidHint 边界', () => {
  it('合法：单行非空且不超上限', () => {
    expect(isValidHint('一条合法的路由提示')).toBe(true);
    expect(isValidHint('  前后空白会被 trim  ')).toBe(true);
    expect(isValidHint('a'.repeat(HINT_MAX_CHARS))).toBe(true);
  });

  it('非法：空串与纯空白', () => {
    expect(isValidHint('')).toBe(false);
    expect(isValidHint('   ')).toBe(false);
  });

  it('非法：含换行（多行输出拒绝）', () => {
    expect(isValidHint('第一行\n第二行')).toBe(false);
    expect(isValidHint('含回车\r换行')).toBe(false);
  });

  it('非法：超长（> 160 字符）', () => {
    expect(isValidHint('a'.repeat(HINT_MAX_CHARS + 1))).toBe(false);
  });
});

describe('buildSkillHintRequest 请求构建', () => {
  it('短描述不构建（零模型开销）', () => {
    expect(buildSkillHintRequest('demo', '短描述')).toBeUndefined();
    expect(shouldCompressHint('短描述')).toBe(false);
    expect(shouldCompressHint('a'.repeat(HINT_PREVIEW_MAX_CHARS))).toBe(false);
  });

  it('长描述构建完整请求（key/placeholder 就绪）', () => {
    const longDesc = 'x'.repeat(250);
    const request = buildSkillHintRequest('demo', longDesc);
    expect(request).toBeDefined();
    expect(request!.name).toBe('demo');
    expect(request!.description).toBe(longDesc);
    expect(request!.key).toBe(buildHintKey('demo', longDesc));
    expect(request!.placeholder).toBe(previewSkillHint(longDesc));
  });
});

describe('buildCompressPrompt 提示词语义', () => {
  it('含技能名与描述本体', () => {
    const prompt = buildCompressPrompt('demo', '很长的一段原始描述');
    expect(prompt).toContain('demo');
    expect(prompt).toContain('很长的一段原始描述');
  });

  it('含 12 词上限与单行输出约束', () => {
    const prompt = buildCompressPrompt('demo', 'desc');
    expect(prompt).toContain('12 个词');
    expect(prompt).toContain('单行');
  });
});

describe('buildUnusableHintKey 失败记忆键', () => {
  it('按 key+model 维度区分（换模型可重试）', () => {
    const key = buildHintKey('demo', 'desc');
    expect(buildUnusableHintKey(key, 'model-a')).not.toBe(buildUnusableHintKey(key, 'model-b'));
    expect(buildUnusableHintKey(key, 'model-a')).toBe(buildUnusableHintKey(key, 'model-a'));
    expect(buildUnusableHintKey(key, 'model-a')).toContain(key);
  });
});

describe('normalizeHintDescription', () => {
  it('折行与制表符折叠为单行空格', () => {
    expect(normalizeHintDescription('a\nb\r\nc\td')).toBe('a b c d');
    expect(normalizeHintDescription('  前后空白  ')).toBe('前后空白');
  });
});

describe('renderSkillsIndexBlock hints 接线', () => {
  it('命中 hint 以压缩结果替代原描述；未命中保持原描述', () => {
    const longDesc = 'x'.repeat(250);
    const hintKey = buildHintKey('demo', longDesc);
    const block = renderSkillsIndexBlock(
      [{ slug: 'demo', content: '正文', name: 'demo', description: longDesc }],
      { hints: new Map([[hintKey, '压缩后的路由提示']]) },
    );
    expect(block).toContain('- demo: 压缩后的路由提示');
    expect(block).not.toContain(longDesc.slice(0, 40));
    // info 无 hint 的技能保持原描述
    const fallback = renderSkillsIndexBlock([
      { slug: 'plain', content: '正文', description: '原始描述' },
    ]);
    expect(fallback).toContain('- plain: 原始描述');
  });

  it('不传 hints 时输出与既有行为一致（零变化）', () => {
    const skills = [{ slug: 'a', content: 'x', description: '描述 A' }];
    expect(renderSkillsIndexBlock(skills)).toBe(renderSkillsIndexBlock(skills, {}));
  });
});
