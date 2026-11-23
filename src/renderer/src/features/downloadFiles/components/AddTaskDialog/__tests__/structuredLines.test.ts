import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import { buildLinkPlan } from '../submission';
import {
  joinStructuredLines,
  splitStructuredLines,
  validateHeaderLine,
  validateStructuredLines,
  validateUrlLine,
} from '../structuredLines';

describe('结构化行文本', () => {
  it('按行拆分并合并，忽略尾部空行', () => {
    expect(splitStructuredLines('a\nb\n')).toEqual(['a', 'b']);
    expect(joinStructuredLines(['a', 'b'])).toBe('a\nb');
    expect(splitStructuredLines('')).toEqual([]);
  });
});

describe('请求头行校验', () => {
  it('拒绝空行与缺失冒号的行', () => {
    expect(validateHeaderLine('')).toEqual({ code: 'header-required' });
    expect(validateHeaderLine('X-Token')).toEqual({ code: 'header-format' });
  });

  it('拒绝非法请求头名称并接受合法行', () => {
    expect(validateHeaderLine('bad name: value')).toEqual({
      code: 'header-format',
    });
    expect(validateHeaderLine('X-Token: value')).toBeNull();
  });
});

describe('URL 行校验', () => {
  it('复用下载源解析结果标记无效行', () => {
    expect(validateUrlLine('not-a-url')).toMatchObject({
      code: 'url-invalid',
      message: '缺少协议前缀',
    });
    expect(validateUrlLine('https://example.com/file.zip')).toBeNull();
  });

  it('汇总逐行错误位置', () => {
    const errors = validateStructuredLines(
      ['X-A: 1', 'bad line'],
      validateHeaderLine,
    );
    expect(errors.get(1)).toEqual({ code: 'header-format' });
    expect(errors.has(0)).toBe(false);
  });
});

describe('结构化输入提交回归', () => {
  it('结构化请求头与附加链接仍生成既有提交计划', () => {
    const headers = joinStructuredLines(['X-Token: abc', 'X-Trace: 1']);
    const extra = joinStructuredLines([
      'https://b/f',
      'https://c/f',
    ]);
    const plan = buildLinkPlan({
      lines: analyzeDownloadInput(extra),
      activeUris: new Set(),
      options: { headers: splitStructuredLines(headers) },
    });

    expect(plan.requests.map((request) => request.url)).toEqual([
      'https://b/f',
      'https://c/f',
    ]);
    expect(plan.requests[0].options.header).toEqual([
      'X-Token: abc',
      'X-Trace: 1',
    ]);
  });
});
