/**
 * @jest-environment node
 */
// info mcpProgressDisplayCore 单测：home 路径缩写 / 展示宽度测量 / 行宽截断 / 进度文案格式化

import {
  abbreviateHomePath,
  formatMcpProgressText,
  measureDisplayWidth,
  truncateByDisplayWidth,
} from '../mcpProgressDisplayCore';

describe('abbreviateHomePath home 路径缩写', () => {
  it('home 目录出现处替换为 ~', () => {
    expect(
      abbreviateHomePath({ text: 'writing C:\\Users\\demo\\app\\log.txt', homeDir: 'C:\\Users\\demo' }),
    ).toBe('writing ~\\app\\log.txt');
  });

  it('多处出现全部替换', () => {
    expect(
      abbreviateHomePath({ text: '/home/demo/a:/home/demo/b', homeDir: '/home/demo' }),
    ).toBe('~/a:~/b');
  });

  it('Windows 路径大小写不敏感替换', () => {
    expect(
      abbreviateHomePath({ text: 'c:\\users\\demo\\data', homeDir: 'C:\\Users\\demo' }),
    ).toBe('~\\data');
  });

  it('不含 home 的文本原样返回', () => {
    expect(abbreviateHomePath({ text: '/var/log/app', homeDir: '/home/demo' })).toBe('/var/log/app');
  });

  it('home 为根路径或空时不替换（防误伤路径分隔符）', () => {
    expect(abbreviateHomePath({ text: '/a/b', homeDir: '/' })).toBe('/a/b');
    expect(abbreviateHomePath({ text: '/a/b', homeDir: '' })).toBe('/a/b');
  });
});

describe('measureDisplayWidth 展示宽度', () => {
  it('ASCII 字符按 1 计', () => {
    expect(measureDisplayWidth('abc')).toBe(3);
  });

  it('CJK 字符按 2 计', () => {
    expect(measureDisplayWidth('部署中')).toBe(6);
  });

  it('混合文本按宽度累加', () => {
    expect(measureDisplayWidth('a部b署')).toBe(6);
  });
});

describe('truncateByDisplayWidth 行宽截断', () => {
  it('未超宽原样返回', () => {
    expect(truncateByDisplayWidth('abc', 10)).toBe('abc');
  });

  it('恰好等于上限原样返回', () => {
    expect(truncateByDisplayWidth('abc', 3)).toBe('abc');
  });

  it('超宽截断并补省略号', () => {
    expect(truncateByDisplayWidth('abcdef', 5)).toBe('abcd…');
  });

  it('CJK 按展示宽度截断', () => {
    expect(truncateByDisplayWidth('部署部署部署', 7)).toBe('部署部…');
  });

  it('上限为 0 返回空串', () => {
    expect(truncateByDisplayWidth('abc', 0)).toBe('');
  });
});

describe('formatMcpProgressText 进度文案格式化', () => {
  it('无消息时仅展示进度计数', () => {
    expect(formatMcpProgressText({ progress: 30, total: 100 })).toBe('30/100');
    expect(formatMcpProgressText({ progress: 0.5 })).toBe('0.5');
  });

  it('有消息有 total 时计数以括号后缀保留可见', () => {
    expect(formatMcpProgressText({ progress: 30, total: 100, message: 'downloading' })).toBe(
      'downloading (30/100)',
    );
  });

  it('长消息截断且计数后缀不丢失', () => {
    const text = formatMcpProgressText({
      progress: 30,
      total: 100,
      message: 'x'.repeat(300),
      maxWidth: 50,
    });
    expect(measureDisplayWidth(text)).toBeLessThanOrEqual(50);
    expect(text.endsWith('(30/100)')).toBe(true);
    expect(text).toContain('…');
  });

  it('无 total 时仅展示消息并受宽度上限约束', () => {
    expect(formatMcpProgressText({ progress: 3, message: 'step', maxWidth: 100 })).toBe('step');
    expect(formatMcpProgressText({ progress: 3, message: 'x'.repeat(20), maxWidth: 10 })).toBe(
      'xxxxxxxxx…',
    );
  });

  it('消息中的 home 路径缩写为 ~', () => {
    expect(
      formatMcpProgressText({
        progress: 1,
        total: 2,
        message: 'reading /home/demo/file',
        homeDir: '/home/demo',
      }),
    ).toBe('reading ~/file (1/2)');
  });

  it('多行消息折叠为单行（不破坏结构化载荷其余字段）', () => {
    const text = formatMcpProgressText({ progress: 5, total: 10, message: 'line1\nline2' });
    expect(text).toBe('line1 line2 (5/10)');
  });

  it('消息为空白时按无消息处理', () => {
    expect(formatMcpProgressText({ progress: 7, total: 10, message: '   ' })).toBe('7/10');
  });

  it('宽度上限过小时退化为仅计数', () => {
    expect(formatMcpProgressText({ progress: 1, total: 1, message: 'msg', maxWidth: 5 })).toBe('1/1');
  });
});
