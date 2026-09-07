import {
  parseGeneratedThreadTitle,
  truncateThreadTitle,
  buildThreadTitlePrompt,
} from '../chat/threadTitleCore';
import {
  isViewableImageExtension,
  buildImageToolResultContent,
} from '../chat/viewImageCore';

describe('threadTitleCore 线程标题纯核心', () => {
  it('parseGeneratedThreadTitle 解析围栏/引号/前缀', () => {
    expect(parseGeneratedThreadTitle('修复登录页 token 校验')).toBe('修复登录页 token 校验');
    expect(parseGeneratedThreadTitle('```\n重构数据层\n```')).toBe('重构数据层');
    expect(parseGeneratedThreadTitle('标题：接口联调')).toBe('接口联调');
    expect(parseGeneratedThreadTitle('「用户系统设计」')).toBe('用户系统设计');
    expect(parseGeneratedThreadTitle('第一行\n第二行')).toBe('第一行');
    expect(parseGeneratedThreadTitle('  ')).toBeNull();
  });

  it('truncateThreadTitle 超长截断加省略号', () => {
    expect(truncateThreadTitle('短标题')).toBe('短标题');
    const long = 'a'.repeat(31);
    expect(truncateThreadTitle(long)).toBe(`${'a'.repeat(30)}…`);
    expect(truncateThreadTitle('   ')).toBe('');
  });

  it('buildThreadTitlePrompt 组装用户请求与助手预览', () => {
    const prompt = buildThreadTitlePrompt('帮我修登录 bug', '好的，我来看下');
    expect(prompt).toContain('帮我修登录 bug');
    expect(prompt).toContain('好的，我来看下');
    expect(buildThreadTitlePrompt('', undefined)).toContain('（无文本）');
  });
});

describe('viewImageCore 图片查看纯核心', () => {
  it('isViewableImageExtension 白名单判定', () => {
    expect(isViewableImageExtension('a/b.png')).toBe(true);
    expect(isViewableImageExtension('a/b.JPG')).toBe(true);
    expect(isViewableImageExtension('a/b.svg')).toBe(false);
    expect(isViewableImageExtension('noext')).toBe(false);
  });

  it('buildImageToolResultContent 产出 file-data 多模态 content', () => {
    const result = buildImageToolResultContent('docs/flow.png', 'abc123');
    expect(result.type).toBe('content');
    expect(result.value[0]).toEqual({ type: 'text', text: expect.stringContaining('flow.png') });
    expect(result.value[1]).toEqual({ type: 'file-data', data: 'abc123', mediaType: 'image/png' });
    // info jpg 归一为 image/jpeg
    const jpg = buildImageToolResultContent('a.JPG', 'x');
    expect(jpg.value[1]).toMatchObject({ mediaType: 'image/jpeg' });
  });
});
