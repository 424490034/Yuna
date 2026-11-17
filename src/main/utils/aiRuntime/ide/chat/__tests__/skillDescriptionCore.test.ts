/**
 * skillDescriptionCore 单测：frontmatter 优先、标题清洗、正文首个非标题段落与长度限制。
 */
import {
  deriveSkillDescriptionFromBody,
  resolveSkillDescription,
  sanitizeSkillDescription,
  SKILL_DESCRIPTION_MAX_CHARS,
  truncateSkillDescription,
} from '../skillDescriptionCore';

describe('sanitizeSkillDescription', () => {
  it('去掉描述中的标题行与空行并折叠为单行', () => {
    expect(sanitizeSkillDescription('## 触发条件\n\n当用户询问 LSP 时使用。')).toBe(
      '当用户询问 LSP 时使用。',
    );
  });

  it('剔除裸块标量标记与代码围栏', () => {
    expect(sanitizeSkillDescription('|\n```\n第一行\n第二行\n```')).toBe('第一行 第二行');
  });

  it('空描述返回空串', () => {
    expect(sanitizeSkillDescription('  \n## 仅标题\n')).toBe('');
  });
});

describe('deriveSkillDescriptionFromBody', () => {
  it('跳过标题与空行，取正文首个非标题段落', () => {
    const body = '# 技能名称\n\n## 触发条件\n\n第一段描述。\n\n第二段描述。';
    expect(deriveSkillDescriptionFromBody(body)).toBe('第一段描述。');
  });

  it('多行同段落折叠为单行', () => {
    expect(deriveSkillDescriptionFromBody('第一行\n第二行\n\n第二段')).toBe('第一行 第二行');
  });

  it('正文只有标题时返回空串', () => {
    expect(deriveSkillDescriptionFromBody('## 触发条件\n## 执行步骤\n')).toBe('');
  });
});

describe('truncateSkillDescription', () => {
  it('自定义预算下英文按词边界截断，不截半个词', () => {
    const text = `${'a'.repeat(30)} ${'bravo '.repeat(20)}`;
    const capped = truncateSkillDescription(text, 80);
    expect(capped.endsWith('…')).toBe(true);
    const cut = capped.slice(0, -1);
    expect(text.startsWith(cut)).toBe(true);
    expect(text.charAt(cut.length)).toBe(' ');
  });

  it('中英混排时保留完整英文词，中文按预算兜底', () => {
    const text = `${'描'.repeat(10)} ${'charlie '.repeat(20)}`;
    const capped = truncateSkillDescription(text, 50);
    const cut = capped.slice(0, -1);
    expect(capped.endsWith('…')).toBe(true);
    expect(text.startsWith(cut)).toBe(true);
    expect(text.charAt(cut.length)).toBe(' ');
  });

  it('未超预算时原样返回', () => {
    expect(truncateSkillDescription('short text', 80)).toBe('short text');
  });
});

describe('resolveSkillDescription', () => {
  it('优先使用清洗后的 frontmatter description', () => {
    expect(
      resolveSkillDescription({
        description: '## 触发条件\n\n使用 LSP 工具。',
        body: '正文描述。',
      }),
    ).toBe('使用 LSP 工具。');
  });

  it('描述缺失时回退正文首个非标题段落', () => {
    expect(
      resolveSkillDescription({
        description: '',
        body: '# 标题\n\n正文首段。\n\n正文次段。',
      }),
    ).toBe('正文首段。');
  });

  it('长描述限制为单行上限', () => {
    const description = '描'.repeat(SKILL_DESCRIPTION_MAX_CHARS + 20);
    const resolved = resolveSkillDescription({ description });
    expect(resolved.length).toBeLessThanOrEqual(SKILL_DESCRIPTION_MAX_CHARS);
    expect(resolved.endsWith('…')).toBe(true);
  });

  it('英文长描述按最后一个词边界截断，不截半个词', () => {
    const description = 'abcdefgh '.repeat(30);
    const resolved = resolveSkillDescription({ description });
    expect(resolved.endsWith('…')).toBe(true);
    const cut = resolved.slice(0, -1);
    expect(description.startsWith(cut)).toBe(true);
    expect(description.charAt(cut.length)).toBe(' ');
  });

  it('无空格 CJK 长描述按预算截断', () => {
    const description = '技能描述'.repeat(40);
    const resolved = resolveSkillDescription({ description });
    expect(resolved.length).toBe(SKILL_DESCRIPTION_MAX_CHARS);
    expect(resolved.endsWith('…')).toBe(true);
  });

  it('词边界过早时回退预算截断，避免丢弃过多内容', () => {
    const description = `short ${'x'.repeat(200)}`;
    const resolved = resolveSkillDescription({ description });
    expect(resolved.length).toBe(SKILL_DESCRIPTION_MAX_CHARS);
    expect(resolved.endsWith('x…')).toBe(true);
  });

  it('中英混排描述在词边界截断，不截半个英文词', () => {
    const description = `技能说明 ${'quick brown fox '.repeat(20)}`;
    const resolved = resolveSkillDescription({ description });
    expect(resolved.endsWith('…')).toBe(true);
    const cut = resolved.slice(0, -1);
    expect(description.startsWith(cut)).toBe(true);
    // info 截断点必须是空白，保证英文单词完整
    expect(description.charAt(cut.length)).toBe(' ');
    expect(cut.endsWith('k')).toBe(true);
  });

  it('中文长描述夹英文词时不切入英文词内部', () => {
    const description = `${'描'.repeat(120)} supercalifragilisticexpialidocious`;
    const resolved = resolveSkillDescription({ description });
    const cut = resolved.slice(0, -1);
    expect(resolved.endsWith('…')).toBe(true);
    expect(cut).not.toContain('supercali');
    expect(description.charAt(cut.length)).toBe(' ');
  });
});
