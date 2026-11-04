/**
 * jsonReadIntegration 回归：read_file 分流渲染（查询头、行选择器切片、字符闸截断、错误透传）
 *
 * 断言工具结果文本本身，不绑定内部实现。
 */
import { renderJsonQueryRead } from '../jsonReadIntegration';
import { parseJsonReadRequest } from '../jsonQueryCore';

/** 从路径解析请求（测试内复用真实解析器，避免手抄差异） */
function requestOf(readPath: string) {
  const parsed = parseJsonReadRequest(readPath);
  if (!parsed) {
    throw new Error(`expected a JSON query request for ${readPath}`);
  }
  return parsed;
}

/** 渲染辅助：按 read_file 入参路径形态渲染 */
function render(readPath: string, text: string) {
  return renderJsonQueryRead({ text, filePath: parsedPath(readPath), request: requestOf(readPath) });
}

/** 取出剥离查询串后的路径（与调用方一致） */
function parsedPath(readPath: string): string {
  return (readPath.split('?')[0] as string).split(':')[0] as string;
}

describe('renderJsonQueryRead · 成功渲染', () => {
  const data = JSON.stringify({
    items: [
      { id: 1, name: 'alpha' },
      { id: 2, name: 'beta' },
      { id: 3, name: 'gamma' },
    ],
    meta: { total: 3 },
  });

  it('查询头标注路径与过滤器，模型可据此构造下一页', () => {
    const out = render('data.json?q=.meta.total', data);
    expect(out.error).toBeUndefined();
    expect(out.text.split('\n')[0]).toBe('[data.json?q=.meta.total]');
    expect(out.text).toContain('3');
  });

  it('raw/compact 修饰符回显在查询头', () => {
    const out = render('data.json?q=.items[].name&raw=true&compact=true', data);
    expect(out.text.split('\n')[0]).toBe('[data.json?q=.items[].name&raw=true&compact=true]');
  });

  it('行选择器作用在查询输出上并给出提示', () => {
    const out = render('data.json?q=.items[].name&raw=true:2-3', data);
    const lines = out.text.split('\n');
    expect(lines[0]).toBe('[data.json?q=.items[].name&raw=true]');
    expect(lines.slice(1, 3)).toEqual(['beta', 'gamma']);
    expect(out.text).toContain('line selector :2-3 applied to the query output (2 lines)');
    expect(out.totalLines).toBe(2);
  });

  it('行选择器越界时得到空切片而不抛错', () => {
    const out = render('data.json?q=.items[].name&raw=true:99-100', data);
    expect(out.error).toBeUndefined();
    expect(out.totalLines).toBe(0);
  });

  it('超长输出按字符闸截断并提示收窄过滤器或翻页', () => {
    const wide = JSON.stringify({ rows: Array.from({ length: 4000 }, (_, i) => ({ i, pad: 'x'.repeat(40) })) });
    const out = render('big.json?q=.rows[]', wide);
    expect(out.text).toContain('output truncated at');
    expect(out.text).toContain('narrow the filter or add ?offset=/&limit=');
    // info 字符闸只截断正文（50000 字符），查询头与尾注不计入；正文不得超出该上限
    const body = out.text.slice(out.text.indexOf(']\n') + 2, out.text.indexOf('\n\n[output truncated'));
    expect(body.length).toBe(50_000);
  });
});

describe('renderJsonQueryRead · 错误透传', () => {
  it('查询错误返回 error 文本并置空 body', () => {
    const out = render('data.json?q=.missing[] | map(.)', '{"a":1}');
    expect(out.error).toMatch(/^error: unsupported JSON filter/);
    expect(out.text).toBe('');
    expect(out.totalLines).toBe(0);
  });

  it('非法 JSON 的错误带路径', () => {
    const out = render('data.json?q=.', '{oops');
    expect(out.error).toContain('data.json is not valid JSON');
  });
});
