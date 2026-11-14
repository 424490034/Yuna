/**
 * streamingHtmlCore 单测：跨块标签、未闭合容忍、实体、截断与超时
 * @jest-environment node
 */
import { createStreamingHtmlExtractor } from '../streamingHtmlCore';
import type { StreamingHtmlLimits } from '../streamingHtmlTypes';

// 依次喂入文本块并返回最终结果
function extract(chunks: string[], limits?: Partial<StreamingHtmlLimits>) {
  const extractor = createStreamingHtmlExtractor({
    maxChars: 1000,
    maxDurationMs: 1000,
    ...limits,
  });
  for (const chunk of chunks) {
    extractor.feed(chunk);
  }
  return extractor.finish();
}

describe('createStreamingHtmlExtractor', () => {
  it('提取标题与正文并跳过行内标签', () => {
    const result = extract([
      '<html><head><title>My Page</title></head>',
      '<body><h1>H</h1><p>Hello <b>world</b></p></body></html>',
    ]);
    expect(result.title).toBe('My Page');
    expect(result.text).toContain('H');
    expect(result.text).toContain('Hello world');
    expect(result.failed).toBe(false);
  });

  it('标签与正文跨块时按边界续接', () => {
    const result = extract(['<p>He', 'llo</', 'p><p>Wor', 'ld</p>']);
    expect(result.text).toBe('Hello\n\nWorld');
  });

  it('script 标签与关闭标签跨块时整块跳过', () => {
    const result = extract(['<script>var a=1;', 'more</scr', 'ipt><p>ok</p>']);
    expect(result.text).toBe('ok');
    expect(result.text).not.toContain('var');
  });

  it('未闭合标签在结束输入时按容忍语义丢弃', () => {
    const result = extract(['<div><p>text<span']);
    expect(result.text).toBe('text');
  });

  it('不完整标签片段跨块后正常解析', () => {
    const result = extract(['<di', 'v><p>a</p>']);
    expect(result.text).toBe('a');
  });

  it('实体跨块时等待补全再解码', () => {
    const result = extract(['a &am', 'p; b']);
    expect(result.text).toBe('a & b');
  });

  it('注释跨块时整段跳过', () => {
    const result = extract(['<!-- sec', 'ret --><p>ok</p>']);
    expect(result.text).toBe('ok');
  });

  it('字面量小于号按普通文本保留', () => {
    const result = extract(['a < b']);
    expect(result.text).toBe('a < b');
  });

  it('超出字符上限时截断并停止', () => {
    const result = extract(['<p>abcdefghij</p>'], { maxChars: 5 });
    expect(result.truncated).toBe(true);
    expect(result.chars).toBeLessThanOrEqual(5);
  });

  it('超出时间上限时停止并保留已提取正文', () => {
    let clock = 0;
    const extractor = createStreamingHtmlExtractor({
      maxChars: 1000,
      maxDurationMs: 100,
      now: () => clock,
    });
    extractor.feed('hello');
    clock = 1000;
    expect(extractor.stopped).toBe(false);
    extractor.feed('world');
    const result = extractor.finish();
    expect(result.timedOut).toBe(true);
    expect(extractor.stopped).toBe(true);
    expect(result.text).toBe('hello');
  });

  it('未闭合标题在结束输入时仍可提取', () => {
    const result = extract(['<title>Draft']);
    expect(result.title).toBe('Draft');
    expect(result.text).toBe('');
  });
});
