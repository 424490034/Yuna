import {
  buildRequestOptions,
  parseLegacySession,
  parseSelectFile,
  recognizableType,
} from '../sessionParser';

describe('旧版会话解析', () => {
  it('解析条目、请求选项与 Tracker', () => {
    const session = [
      'https://example.com/files/a.bin',
      '  gid=0123456789abcdef',
      '  dir=C:\\Downloads',
      '  out=a.bin',
      '  header=X-Token: abc',
      '  referer=https://example.com',
      '',
      'meta.torrent',
      '  gid=fedcba9876543210',
      '  dir=C:\\Downloads',
      '  out=meta',
      '  select-file=1-2',
      '  bt-tracker=http://t1/announce,http://t2/announce',
      '',
    ].join('\n');
    const entries = parseLegacySession(Buffer.from(session, 'utf8'));
    expect(entries).toHaveLength(2);
    expect(entries[0].gid).toBe('0123456789abcdef');
    expect(entries[0].requestOptions).toEqual(['header', 'referer']);
    expect(entries[0].reason).toBe('request-settings-required');
    expect(buildRequestOptions(entries[0], 'http')).toEqual({
      header: 'X-Token: abc',
      referer: 'https://example.com',
    });
    expect(entries[1].gid).toBe('fedcba9876543210');
    expect(entries[1].trackers).toEqual([
      'http://t1/announce',
      'http://t2/announce',
    ]);
    expect(entries[1].options['select-file']).toBe('1-2');
  });

  it('非法 GID 与重复 GID 标记为无效记录', () => {
    const invalid = parseLegacySession(
      Buffer.from('http://a/1\n  gid=not-a-gid\n', 'utf8'),
    );
    expect(invalid[0].reason).toBe('invalid-record');
    const duplicate = parseLegacySession(
      Buffer.from(
        'http://a/1\n  gid=0123456789abcdef\nhttp://a/2\n  gid=0123456789abcdef\n',
        'utf8',
      ),
    );
    expect(duplicate.every((entry) => entry.reason === 'invalid-record')).toBe(
      true,
    );
  });

  it('解析文件选择范围', () => {
    expect(parseSelectFile('1-2,4', 5)).toEqual({
      files: [1, 2, 4],
      known: true,
    });
    expect(parseSelectFile(undefined, 5)).toEqual({
      files: [],
      known: false,
    });
    expect(() => parseSelectFile('3-1', 5)).toThrow(
      'legacyImport.invalidSource',
    );
    expect(() => parseSelectFile('1-9', 5)).toThrow(
      'legacyImport.invalidSource',
    );
  });

  it('识别资源类型', () => {
    expect(recognizableType('https://a/b')).toBe('http');
    expect(recognizableType('magnet:?xt=urn:btih:abc')).toBe('magnet');
    expect(recognizableType('a.torrent')).toBe('bt');
    expect(recognizableType('ftp://a/b')).toBe('unknown');
  });
});
