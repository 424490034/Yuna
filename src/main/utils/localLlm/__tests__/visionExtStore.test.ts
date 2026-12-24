/**
 * 视觉外部扩展配置存储与 SKILL.md 解析测试。
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadVisionExtConfig, parseSkillMarkdown, saveVisionExtConfig } from '../visionExtStore';

describe('visionExtStore', () => {
  it('原子读写配置往返一致，缺失文件回落默认空配置', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'vext-store-'));
    try {
      expect((await loadVisionExtConfig(tmp)).enabledServerIds).toEqual([]);
      await saveVisionExtConfig(tmp, {
        enabledServerIds: ['s1'],
        enabledSkillIds: ['k1'],
        addedMcpIds: ['s1'],
        customSkills: [{ id: 'k1', name: '票据提取', content: '输出 JSON', origin: 'custom' }],
      });
      const loaded = await loadVisionExtConfig(tmp);
      expect(loaded.enabledServerIds).toEqual(['s1']);
      expect(loaded.customSkills[0].name).toBe('票据提取');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('parseSkillMarkdown 提取 front matter 后正文并保留目录名', () => {
    const md = '---\nname: ocr-pack\ndescription: 票据识别\n---\n请逐行提取票据金额和日期。';
    const out = parseSkillMarkdown(md, '票据技能');
    expect(out.name).toBe('票据技能');
    expect(out.content).toBe('请逐行提取票据金额和日期。');
  });

  it('不规范 front matter 的 SKILL.md 也能剥离头部拿到正文', () => {
    const md = '---\ntitle: 自定义中文标题\n---\n这里是纯 Markdown 方法正文。';
    expect(parseSkillMarkdown(md, '自定义').content).toBe('这里是纯 Markdown 方法正文。');
  });
});
