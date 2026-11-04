/**
 * jsonQueryCore 回归：JSON 查询子集的过滤、分页、错误与非 JSON 不误判
 *
 * 断言消费者视角（read_file 看到的文本），不绑定内部 AST 结构。
 */
import {
  JsonQueryError,
  executeJsonQuery,
  isJsonQueryCandidate,
  opensLikeJson,
  parseJsonReadRequest,
  parseJsonSelector,
} from '../jsonQueryCore';

/** 构造普通单文档测试用 JSON 文本 */
function doc(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** 构造选择器（测试里显式表达参数组合） */
function sel(
  query: string,
  extra: { raw?: boolean; compact?: boolean; offset?: number; limit?: number } = {},
) {
  const page =
    extra.offset === undefined && extra.limit === undefined
      ? undefined
      : { offset: extra.offset ?? 0, limit: extra.limit ?? 100 };
  return {
    query,
    raw: extra.raw ?? false,
    compact: extra.compact ?? false,
    ...(page ? { page } : {}),
  };
}

describe('parseJsonSelector · 查询串解析', () => {
  it('q 与 query 等价，缺省为恒等过滤器', () => {
    expect(parseJsonSelector('q=.foo')?.query).toBe('.foo');
    expect(parseJsonSelector('query=.bar')?.query).toBe('.bar');
    expect(parseJsonSelector('raw=true')?.query).toBe('.');
  });

  it('raw/compact 布尔与 offset/limit 数值', () => {
    const parsed = parseJsonSelector('q=.[]&raw=true&compact=1&offset=2&limit=5');
    expect(parsed).toEqual({
      query: '.[]',
      raw: true,
      compact: true,
      page: { offset: 2, limit: 5 },
    });
  });

  it('只给 limit 时 offset 取 0；limit 上限收敛到 1000', () => {
    expect(parseJsonSelector('q=.[]&limit=3')?.page).toEqual({ offset: 0, limit: 3 });
    expect(parseJsonSelector('q=.[]&limit=99999')?.page).toEqual({ offset: 0, limit: 1000 });
  });

  it('百分号解码；非法编码按原文保留（% 取模不是合法编码）', () => {
    expect(parseJsonSelector('q=.a%20b')?.query).toBe('.a b');
    expect(parseJsonSelector('q=.a%zz')?.query).toBe('.a%zz');
  });

  it('没有白名单参数的查询串返回 null（走普通路径）', () => {
    expect(parseJsonSelector('foo=bar')).toBeNull();
    expect(parseJsonSelector('')).toBeNull();
  });
});

describe('parseJsonReadRequest · 路径形态与行选择器', () => {
  it('解析 xxx.json?q= 与末尾行选择器', () => {
    expect(parseJsonReadRequest('a/b.json?q=.items[]')).toEqual({
      jsonPath: 'a/b.json',
      selector: sel('.items[]'),
    });
    expect(parseJsonReadRequest('a/b.json?q=.[]&raw=true:3-5')).toEqual({
      jsonPath: 'a/b.json',
      selector: sel('.[]', { raw: true }),
      lineSelector: '3-5',
    });
  });

  it('非查询形态返回 null', () => {
    expect(parseJsonReadRequest('a/b.json')).toBeNull();
    expect(parseJsonReadRequest('a/b.json?foo=1')).toBeNull();
    expect(parseJsonReadRequest('?q=.')).toBeNull();
  });
});

describe('isJsonQueryCandidate · 非 JSON 路径不误判', () => {
  it('.json/.jsonl/.ndjson 及其备份名准入', () => {
    expect(isJsonQueryCandidate('a.json', '')).toBe(true);
    expect(isJsonQueryCandidate('a.jsonl', '')).toBe(true);
    expect(isJsonQueryCandidate('a.ndjson~', '')).toBe(true);
    expect(isJsonQueryCandidate('config.json.bak', '')).toBe(true);
  });

  it('内容以 { 或 [ 开头的无扩展名文件准入', () => {
    expect(opensLikeJson('\uFEFF  \n {"a":1}')).toBe(true);
    expect(opensLikeJson('  [1,2]')).toBe(true);
    expect(opensLikeJson('  plain text')).toBe(false);
    expect(isJsonQueryCandidate('data.txt', '[1]')).toBe(true);
  });

  it('图片等二进制路径即便带 ?q= 也不准入', () => {
    expect(isJsonQueryCandidate('shot.png', '\u0089PNG')).toBe(false);
    expect(isJsonQueryCandidate('clip.mp4', '')).toBe(false);
  });
});

describe('executeJsonQuery · 过滤子集', () => {
  const data = doc({
    name: 'root',
    nested: { deep: { value: 42 } },
    items: [
      { id: 1, status: 'ok', label: 'first' },
      { id: 2, status: 'fail', label: 'second' },
      { id: 3, status: 'ok', label: 'third' },
    ],
    tags: ['a', 'b'],
  });

  it('`.` 恒等返回整文档', () => {
    expect(executeJsonQuery(data, 'x.json', sel('.', { compact: true }))).toBe(
      JSON.stringify(JSON.parse(data)),
    );
  });

  it('`raw=true` 字符串不加引号；默认加引号', () => {
    expect(executeJsonQuery(data, 'x.json', sel('.name', { raw: true }))).toBe('root');
    expect(executeJsonQuery(data, 'x.json', sel('.name', { raw: true, compact: true }))).toBe('root');
  });

  it('`.foo.bar` 多级取值', () => {
    expect(executeJsonQuery(data, 'x.json', sel('.nested.deep.value', { compact: true }))).toBe('42');
  });

  it('`.items[]` 展开数组元素（每行一个值）', () => {
    const out = executeJsonQuery(data, 'x.json', sel('.items[].id', { compact: true }));
    expect(out.split('\n')).toEqual(['1', '2', '3']);
  });

  it('`.[]` 与 `.[N]`（含负数下标）', () => {
    expect(executeJsonQuery(data, 'x.json', sel('.tags[]', { raw: true }))).toBe('a\nb');
    expect(executeJsonQuery(data, 'x.json', sel('.tags[1]', { raw: true }))).toBe('b');
    expect(executeJsonQuery(data, 'x.json', sel('.tags[-1]', { raw: true }))).toBe('b');
    expect(executeJsonQuery(data, 'x.json', sel('.tags[9]', { compact: true }))).toBe('null');
  });

  it('`|` 管道串联阶段', () => {
    const out = executeJsonQuery(
      data,
      'x.json',
      sel('.items[] | .label', { raw: true, compact: true }),
    );
    expect(out.split('\n')).toEqual(['first', 'second', 'third']);
  });

  it('`select(.field == "x")` 按值筛选', () => {
    const out = executeJsonQuery(
      data,
      'x.json',
      sel('.items[] | select(.status == "ok") | .id', { compact: true }),
    );
    expect(out.split('\n')).toEqual(['1', '3']);
  });

  it('select 支持数字比较与裸字段真值', () => {
    const out = executeJsonQuery(
      data,
      'x.json',
      sel('.items[] | select(.id >= 2) | .label', { raw: true }),
    );
    expect(out.split('\n')).toEqual(['second', 'third']);
    const truthy = executeJsonQuery(
      doc([{ on: true }, { on: false }, { on: 0 }]),
      'y.json',
      sel('.[] | select(.on)', { compact: true }),
    );
    // info jq 真值：false/null 为假，0 与空串为真
    expect(truthy.split('\n')).toEqual(['{"on":true}', '{"on":0}']);
  });

  it('jsonl 逐行多文档（注释行与空行跳过）', () => {
    const jsonl = ['{"id":1}', '', '{"id":2}'].join('\n');
    expect(executeJsonQuery(jsonl, 'a.jsonl', sel('.id', { compact: true }))).toBe('1\n2');
  });
});

describe('executeJsonQuery · 分页', () => {
  const data = doc({ items: Array.from({ length: 7 }, (_, index) => ({ id: index + 1 })) });

  it('单数组结果按元素翻页并给续读提示', () => {
    const out = executeJsonQuery(data, 'x.json', sel('.items', { compact: true, offset: 2, limit: 2 }));
    const lines = out.split('\n');
    expect(lines[0]).toBe('[{"id":3},{"id":4}]');
    expect(lines[1]).toContain('3 more items');
    expect(lines[1]).toContain('limit=2&offset=4');
  });

  it('结果流按条翻页（一行一值）', () => {
    const out = executeJsonQuery(
      data,
      'x.json',
      sel('.items[].id', { compact: true, offset: 5, limit: 2 }),
    );
    const lines = out.split('\n');
    expect(lines.slice(0, 2)).toEqual(['6', '7']);
    // info 最后一页无剩余条目时不追加续读提示
    expect(out).not.toContain('to continue');
  });

  it('offset 越过末尾给出明确提示，不返回空串', () => {
    const out = executeJsonQuery(data, 'x.json', sel('.items[].id', { offset: 99, limit: 5 }));
    expect(out).toContain('past the last result');
  });

  it('续读提示里的过滤器可直接拼回路径并解析出同一过滤器', () => {
    const out = executeJsonQuery(data, 'x.json', sel('.items[] | .id', { limit: 1, raw: true }));
    const hint = out.split('\n')[1] as string;
    const queryString = hint.slice(hint.indexOf('?') + 1, hint.indexOf(' to continue'));
    // info 续读串必须能被 read_file 原样解析回同一过滤器与修饰符
    const parsed = parseJsonSelector(queryString);
    expect(parsed?.query).toBe('.items[] | .id');
    expect(parsed?.raw).toBe(true);
    expect(parsed?.page).toEqual({ offset: 1, limit: 1 });
  });
});

describe('executeJsonQuery · 错误与边界', () => {
  it('不支持的过滤器明确报“不支持”，不静默返回空', () => {
    expect(() => executeJsonQuery('{}', 'x.json', sel('.a | map(.b)'))).toThrow(JsonQueryError);
    expect(() => executeJsonQuery('{}', 'x.json', sel('.a | map(.b)'))).toThrow(/unsupported JSON filter/);
    expect(() => executeJsonQuery('{}', 'x.json', sel('select(.a and .b)'))).toThrow(/does not support and\/or/);
    expect(() => executeJsonQuery('{}', 'x.json', sel('.items[1:3]'))).toThrow(/unsupported bracket expression/);
  });

  it('非法 JSON 报错并指出路径', () => {
    expect(() => executeJsonQuery('{oops', 'x.json', sel('.'))).toThrow(/x\.json is not valid JSON/);
    expect(() => executeJsonQuery('{oops\n{"a":1}', 'a.jsonl', sel('.'))).toThrow(/line 1 of a\.jsonl/);
  });

  it('类型不符的取值报错（不能对数组取字段）', () => {
    expect(() => executeJsonQuery('[1,2]', 'x.json', sel('.foo'))).toThrow(/cannot index array with "foo"/);
  });

  it('无命中时给出明确提示而非空串', () => {
    // info 空数组展开与 select 全不命中都属「有过滤器但无值」，与 jq 的 null[] 报错区分
    expect(executeJsonQuery('{"items":[]}', 'x.json', sel('.items[]'))).toContain('no values matched filter');
    expect(executeJsonQuery('[1,2]', 'x.json', sel('.[] | select(. > 5)'))).toContain('no values matched filter');
  });

  it('对缺失字段做迭代按 jq 语义报错（不静默给空）', () => {
    expect(() => executeJsonQuery('{"a":1}', 'x.json', sel('.items[]'))).toThrow(/cannot iterate over null/);
  });

  it('空文档返回空结果集提示', () => {
    expect(executeJsonQuery('', 'x.json', sel('.'))).toContain('no values matched filter');
  });
});
