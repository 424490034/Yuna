import { analyzeDownloadSource } from '../download-source';
import { analyzeDownloadInput } from '../download-source-input';

/** 测试用 v1 infoHash */
const HASH = 'a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc';

/** 测试用 v2 多哈希 */
const V2_HASH = `1220${'ab'.repeat(32)}`;

describe('analyzeDownloadSource 规范化', () => {
  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['ftp://example.com/file.zip', 'ftp://example.com/file.zip'],
    ['https://example.com/a?x=one\\two', 'https://example.com/a?x=one\\two'],
    ['http://[::1]:8080/file', 'http://[::1]:8080/file'],
    [
      `magnet:?xt=urn:btih:${HASH}&tr=x`,
      `magnet:?xt=urn:btih:${HASH}&tr=x`,
    ],
  ])('接受可执行表示 %s', (input, requestUrl) => {
    expect(analyzeDownloadSource(input)).toMatchObject({
      status: 'accepted',
      requestUrl,
    });
  });

  it('保留 ASCII 转义并归一化 Unicode 与主机名', () => {
    const result = analyzeDownloadSource(
      'HTTPS://EXAMPLE.COM:443/文件?键=值&sig=a%2Fb%5Cc',
    );
    expect(result).toMatchObject({
      status: 'accepted',
      requestUrl:
        'https://example.com/%E6%96%87%E4%BB%B6?%E9%94%AE=%E5%80%BC&sig=a%2Fb%5Cc',
    });
  });

  it('混合 v1 与 v2 的磁力链接按 v1 接受', () => {
    expect(
      analyzeDownloadSource(
        `magnet:?xt=urn:btih:${HASH}&xt=urn:btmh:${V2_HASH}`,
      ),
    ).toMatchObject({ status: 'accepted' });
  });
});

describe('analyzeDownloadSource 拒绝', () => {
  it.each([
    ['example.com/a', 'missingScheme'],
    ['https://a/\tfile', 'controlCharacter'],
    ['https://a/\0file', 'controlCharacter'],
    ['https://a/\u007ffile', 'controlCharacter'],
    ['https://a/\ud800', 'invalidUnicode'],
    ['https://a:70000/f', 'invalidPort'],
    ['https://[:::1]/a', 'invalidHost'],
    ['https://user:pass@a/f', 'credentialsInUrl'],
    ['https://@a/f', 'credentialsInUrl'],
    ['file:///tmp/a', 'unsupportedProtocol'],
    ['ftps://a/f', 'unsupportedProtocol'],
    ['magnet:?xt=urn:btih:bad', 'invalidMagnet'],
    [`magnet:?xt=urn:btmh:${V2_HASH}`, 'invalidMagnet'],
    [`magnet:xt=urn:btih:${HASH}`, 'invalidMagnet'],
  ])('拒绝 %s', (input, reason) => {
    expect(analyzeDownloadSource(input)).toMatchObject({
      status: 'rejected',
      diagnostic: { reason },
    });
  });

  it('拒绝超出长度上限的链接', () => {
    expect(
      analyzeDownloadSource(`https://example.com/${'文'.repeat(2000)}`),
    ).toMatchObject({
      status: 'rejected',
      diagnostic: { reason: 'urlTooLong' },
    });
  });
});

describe('analyzeDownloadSource 可修正建议', () => {
  it.each([
    ['https://example.com?', 'ambiguousStructure'],
    ['https:example.com/a', 'ambiguousStructure'],
    ['https://a/dir\\file', 'ambiguousBackslash'],
    ['https://a/a b', 'unescapedCharacter'],
    ['https://a/file%ZZ', 'invalidPercentEncoding'],
    ['https://a/a/../b', 'ambiguousStructure'],
    ['http://127.1/a', 'ambiguousStructure'],
    ["https://a/?sig='value'", 'ambiguousStructure'],
  ])('为 %s 提供修正而非直接执行', (input, reason) => {
    const result = analyzeDownloadSource(input);
    expect(result).toMatchObject({
      status: 'needsCorrection',
      diagnostic: { reason },
    });
    expect(result).not.toHaveProperty('requestUrl');
  });

  it('路径反斜杠同时提供两种含义', () => {
    expect(
      analyzeDownloadSource('https://a/dir\\file?sig=%2f'),
    ).toMatchObject({
      corrections: [
        {
          action: 'usePathSeparators',
          url: 'https://a/dir/file?sig=%2f',
        },
        {
          action: 'encodeLiteralCharacters',
          url: 'https://a/dir%5Cfile?sig=%2f',
        },
      ],
    });
  });

  it('非法百分号提供转义建议', () => {
    expect(analyzeDownloadSource('https://a/file%ZZ')).toMatchObject({
      corrections: [
        {
          action: 'encodeLiteralCharacters',
          url: 'https://a/file%25ZZ',
        },
      ],
    });
  });
});

describe('analyzeDownloadInput 逐行分析', () => {
  it('保留行号、空行与失败行，并展开裸 infoHash', () => {
    const result = analyzeDownloadInput(
      ` https://a/f \r\n\n${HASH}\n\thttps://a/g`,
    );
    expect(result.map(({ line, valid }) => ({ line, valid }))).toEqual([
      { line: 0, valid: true },
      { line: 2, valid: true },
      { line: 3, valid: false },
    ]);
    expect(result[1].url).toBe(`magnet:?xt=urn:btih:${HASH}`);
  });

  it('不按行拆分容器型输入', () => {
    expect(
      analyzeDownloadInput('curl --data x\nhttps://a/f').every(
        (line) => !line.valid,
      ),
    ).toBe(true);
  });

  it('超过行数上限时返回单条拒绝结果', () => {
    const text = Array.from({ length: 1001 }, () => 'https://a/f').join('\n');
    expect(analyzeDownloadInput(text)).toMatchObject([
      {
        valid: false,
        analysis: {
          status: 'rejected',
          diagnostic: { reason: 'tooManySources' },
        },
      },
    ]);
  });
});
