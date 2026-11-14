import {
  builtinInterpreters,
  interpretContainer,
  interpretTaskInput,
  magnetLineInterpreter,
  multilineUrlInterpreter,
} from '../inputParsers';
import { curlInterpreter } from '../interpreters/curl';
import { jsonInterpreter } from '../interpreters/json';

/** 测试用 v1 infoHash */
const HASH = 'a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc';

/** 测试用 v2 多哈希 */
const V2_HASH = `1220${'ab'.repeat(32)}`;

describe('多行 URL 解释器', () => {
  it('只返回可提交行', () => {
    expect(multilineUrlInterpreter.tryInterpret('https://a/f\ninvalid')).toEqual({
      urls: ['https://a/f'],
    });
  });

  it('没有任何有效行时返回 null', () => {
    expect(multilineUrlInterpreter.tryInterpret('invalid')).toBeNull();
  });
});

describe('磁力链接解释器', () => {
  it('展开裸 40 位 infoHash', () => {
    expect(magnetLineInterpreter.tryInterpret(HASH.toUpperCase())).toMatchObject({
      urls: [`magnet:?xt=urn:btih:${HASH}`],
    });
  });

  it('接受 v1 磁力链接', () => {
    expect(
      magnetLineInterpreter.tryInterpret(`magnet:?xt=urn:btih:${HASH}`),
    ).toMatchObject({ urls: [`magnet:?xt=urn:btih:${HASH}`] });
  });

  it('拒绝仅含 v2 的磁力链接', () => {
    expect(
      magnetLineInterpreter.tryInterpret(`magnet:?xt=urn:btmh:${V2_HASH}`),
    ).toMatchObject({ rejected: true });
  });

  it('多行输入不参与磁力解释', () => {
    expect(
      magnetLineInterpreter.tryInterpret(
        `magnet:?xt=urn:btih:${HASH}\nhttps://a/f`,
      ),
    ).toBeNull();
  });
});

describe('cURL 解释器', () => {
  it('解析请求头、代理、输出文件与 GET 方法', () => {
    expect(
      curlInterpreter.tryInterpret(
        "curl 'https://a/f' -H 'X-Token: abc' -A 'UA' -e 'https://ref' -b 'k=v' -x 'http://p:8080' -o 'out.bin' -X GET",
      ),
    ).toMatchObject({
      urls: ['https://a/f'],
      headers: {
        'X-Token': 'abc',
        'User-Agent': 'UA',
        Referer: 'https://ref',
        Cookie: 'k=v',
      },
      proxy: 'http://p:8080',
      filename: 'out.bin',
    });
  });

  it('解析 --url 与 --globoff', () => {
    expect(
      curlInterpreter.tryInterpret(
        "curl -g --url='https://a/{one,two}' --header 'X-Signature: token'",
      ),
    ).toMatchObject({
      urls: ['https://a/{one,two}'],
      headers: { 'X-Signature': 'token' },
    });
  });

  it('将 -u 转为 Basic Authorization', () => {
    expect(
      curlInterpreter.tryInterpret("curl -u 'user:pass' 'https://a/f'"),
    ).toMatchObject({
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    });
  });

  it.each([
    "curl 'https://a/f' -X POST",
    "curl 'https://a/f' --data x",
    "curl 'https://a/f' -b cookies.txt",
    "curl 'https://a/f' -u username",
    "curl 'https://a/f' 'https://b/f' -o one.bin",
    "curl 'https://a/{one,two}'",
    'curl "https://a/$TOKEN"',
    'curl https://a/$(whoami)',
    'curl https://a/f; rm -rf /',
    'curl https://a/f | cat',
    "curl 'https://a/f",
    'curl.exe https://a/f',
  ])('拒绝危险或不支持的片段 %s', (input) => {
    expect(curlInterpreter.tryInterpret(input)).toMatchObject({
      rejected: true,
    });
  });

  it('非 cURL 输入返回 null', () => {
    expect(curlInterpreter.tryInterpret('https://a/f')).toBeNull();
  });
});

describe('JSON 解释器', () => {
  it('解析字符串数组', () => {
    expect(
      jsonInterpreter.tryInterpret('["https://a/f","https://b/f"]'),
    ).toMatchObject({ urls: ['https://a/f', 'https://b/f'] });
  });

  it('解析单个 JSON 字符串', () => {
    expect(jsonInterpreter.tryInterpret('"https://a/f"')).toMatchObject({
      urls: ['https://a/f'],
    });
  });

  it.each([
    '["https://a/f",42]',
    '"https://a/f',
    '"https://a/f\\nhttps://b/f"',
  ])('拒绝无效 JSON 容器 %s', (input) => {
    expect(jsonInterpreter.tryInterpret(input)).toMatchObject({
      rejected: true,
    });
  });

  it('非 JSON 输入返回 null', () => {
    expect(jsonInterpreter.tryInterpret('https://a/f')).toBeNull();
  });
});

describe('解释器注册', () => {
  it('按优先级排序', () => {
    expect(builtinInterpreters.map((item) => item.id)).toEqual([
      'builtin:curl',
      'builtin:json',
      'builtin:magnet-line',
      'builtin:multiline-url',
    ]);
  });

  it('按优先级返回首个命中结果', () => {
    expect(interpretTaskInput(`curl 'https://a/f'`)).toMatchObject({
      urls: ['https://a/f'],
    });
    expect(interpretTaskInput(HASH)).toMatchObject({
      urls: [`magnet:?xt=urn:btih:${HASH}`],
    });
  });

  it('容器解释仅处理 cURL 与 JSON', () => {
    expect(interpretContainer('https://a/f')).toBeNull();
    expect(interpretContainer(`curl 'https://a/f'`)).toMatchObject({
      urls: ['https://a/f'],
    });
    expect(interpretContainer('["https://a/f"]')).toMatchObject({
      urls: ['https://a/f'],
    });
  });
});
