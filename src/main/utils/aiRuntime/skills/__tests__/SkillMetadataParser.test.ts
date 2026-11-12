/**
 * SkillMetadataParser 单测：描述优先 frontmatter，缺失时取正文首个非标题段落。
 */
import { parseSkillContent } from '../SkillMetadataParser';

describe('parseSkillContent 描述提取', () => {
  it('优先使用 frontmatter description', () => {
    const metadata = parseSkillContent(
      '---\nname: demo\ndescription: 审查改动\n---\n\n# 标题\n\n正文描述。',
    );
    expect(metadata?.description).toBe('审查改动');
  });

  it('无 frontmatter description 时取正文首个非标题段落', () => {
    const metadata = parseSkillContent(
      '---\nname: demo\n---\n\n# 标题\n\n## 触发条件\n\n第一段描述。\n\n第二段描述。',
    );
    expect(metadata?.description).toBe('第一段描述。');
  });

  it('frontmatter description 残留标题时清洗为单行', () => {
    const metadata = parseSkillContent(
      '---\nname: demo\ndescription: |\n  ## 触发条件\n\n  使用 LSP 工具。\n---\n\n正文。',
    );
    expect(metadata?.description).toBe('使用 LSP 工具。');
  });

  it('完全没有描述与正文段落时返回空串', () => {
    const metadata = parseSkillContent('---\nname: demo\n---\n\n## 只有标题\n');
    expect(metadata?.description).toBe('');
  });
});
