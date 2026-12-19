/**
 * 压缩前缀装配单测：system/tools 与常规轮线上形状同口径。
 */
import {
  buildCompactionPrefixContext,
  renderCompactionSystemText,
  toAnthropicCompactionTools,
} from '../compactionPrefixContextCore';

describe('renderCompactionSystemText', () => {
  it('字符串原样保留，空串视为缺省', () => {
    expect(renderCompactionSystemText('系统提示')).toBe('系统提示');
    expect(renderCompactionSystemText('')).toBeUndefined();
    expect(renderCompactionSystemText(undefined)).toBeUndefined();
  });

  it('多段 system 按发送顺序以空行连接', () => {
    expect(
      renderCompactionSystemText([
        { content: '静态段' },
        { content: '动态尾' },
        { content: '' },
      ]),
    ).toBe('静态段\n\n动态尾');
  });
});

describe('toAnthropicCompactionTools', () => {
  it('工具名映射补齐 name/description/input_schema', () => {
    const tools = toAnthropicCompactionTools({
      read_file: {
        description: '读取文件',
        inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
      },
    });
    expect(tools).toEqual([
      {
        name: 'read_file',
        description: '读取文件',
        input_schema: { type: 'object', properties: { path: { type: 'string' } } },
      },
    ]);
  });

  it('已展开且带 name 的线上定义不二次改写', () => {
    const wire = {
      name: 'read_file',
      description: '读取文件',
      input_schema: { type: 'object' },
    };
    expect(toAnthropicCompactionTools([wire])).toEqual([wire]);
  });

  it('缺省 description/schema 时补稳定空值', () => {
    expect(toAnthropicCompactionTools({ run: {} })).toEqual([
      { name: 'run', description: '', input_schema: { type: 'object' } },
    ]);
  });
});

describe('buildCompactionPrefixContext', () => {
  it('同时装配 system 与 tools', () => {
    const context = buildCompactionPrefixContext({
      system: [{ content: '静态' }, { content: '动态' }],
      tools: { read_file: { description: '读取' } },
    });
    expect(context.system).toBe('静态\n\n动态');
    expect(context.tools).toHaveLength(1);
  });

  it('缺省输入返回空 tools 且不带 system', () => {
    const context = buildCompactionPrefixContext({});
    expect(context.system).toBeUndefined();
    expect(context.tools).toEqual([]);
  });
});
