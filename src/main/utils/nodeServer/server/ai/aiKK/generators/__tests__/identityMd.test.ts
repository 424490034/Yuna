/**
 * @jest-environment node
 */
// info identityMd 生成器单元测试
// info 验证 aiKK 将 petName/personality 正确映射为 OpenClaw identity 输入，
// info 并复用 OpenClaw 统一格式生成 IDENTITY.md 内容

// info Mock agent-config（仅暴露被复用的 generateIdentityMdContent，保持测试隔离）
jest.mock('../../../../../../openclaw/utils/agent-config', () => ({
  generateIdentityMdContent: jest.fn(
    (identity: { name?: string; theme?: string }): string => {
      const lines: string[] = [];
      if (identity.name) {
        lines.push(`# ${identity.name}`);
        lines.push('');
      }
      if (identity.theme) {
        lines.push(identity.theme);
        lines.push('');
      }
      return lines.join('\n');
    },
  ),
}));

import { generateIdentityMdContent } from '../../../../../../openclaw/utils/agent-config';
import { buildIdentityTheme, generateIdentityMd } from '../identityMd';

const mockedGenerateIdentityMdContent =
  generateIdentityMdContent as jest.MockedFunction<
    typeof generateIdentityMdContent
  >;

describe('identityMd', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('生成内容包含 petName 标题', () => {
    const content = generateIdentityMd('小助手', '主人', {
      preset: 'professional',
    });

    expect(content).toContain('# 小助手');
    /* 复用 OpenClaw 生成函数，而非本地拼串 */
    expect(mockedGenerateIdentityMdContent).toHaveBeenCalledWith({
      name: '小助手',
      theme: expect.any(String),
    });
  });

  it('custom 预设时主题包含自定义描述', () => {
    const content = generateIdentityMd('小助手', '主人', {
      preset: 'custom',
      customDescription: '冷静理性，喜欢用列表',
    });

    expect(content).toContain('冷静理性，喜欢用列表');
  });

  it('buildIdentityTheme 包含 userName 与说话风格', () => {
    const theme = buildIdentityTheme('主人', { preset: 'sweet' });

    expect(theme).toContain('主人');
    expect(theme).toContain('温柔体贴');
  });

  it('内置预设直接使用模板 traits，不出现 undefined', () => {
    const content = generateIdentityMd('小助手', '主人', { preset: 'cool' });

    expect(content).not.toContain('undefined');
    expect(content).toContain('性格');
  });
});
