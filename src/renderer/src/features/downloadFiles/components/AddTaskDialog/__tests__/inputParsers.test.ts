import { parseTaskInput } from '../inputParsers';

describe('parseTaskInput', () => {
  it('解析 cURL 命令', () => {
    const result = parseTaskInput(
      "curl 'https://example.com/a.zip' -H 'X-Token: abc' -A 'demo-agent' -e 'https://example.com' -b 'sid=1'",
    );

    expect(result.urls).toEqual(['https://example.com/a.zip']);
    expect(result.headers).toEqual(['X-Token: abc']);
    expect(result.userAgent).toBe('demo-agent');
    expect(result.referer).toBe('https://example.com');
    expect(result.cookie).toBe('sid=1');
  });

  it('解析 JSON 链接数组', () => {
    const result = parseTaskInput(
      '["https://example.com/a", {"url": "magnet:?xt=urn:btih:abc"}]',
    );

    expect(result.urls).toEqual([
      'https://example.com/a',
      'magnet:?xt=urn:btih:abc',
    ]);
  });

  it('解析普通多行链接', () => {
    const result = parseTaskInput(
      'https://example.com/a\nftp://example.com/b\ninvalid',
    );

    expect(result.urls).toEqual([
      'https://example.com/a',
      'ftp://example.com/b',
    ]);
  });
});
