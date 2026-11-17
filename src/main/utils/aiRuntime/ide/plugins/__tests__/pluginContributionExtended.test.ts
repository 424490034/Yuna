/**
 * 插件扩展贡献单测：三类声明解析、非法声明隔离、工具参数校验。
 */
import {
  parsePluginExtendedContributions,
  validateToolArguments,
} from '../pluginContributionExtended';
import { parsePluginManifest } from '../pluginCore';

describe('parsePluginExtendedContributions', () => {
  it('解析工具/钩子/设置三类贡献', () => {
    const parsed = parsePluginExtendedContributions({
      pluginKey: 'demo',
      origin: 'project',
      contribution: {
        tools: [
          {
            name: 'lint_fix',
            description: '自动修复 lint',
            inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
            execution: { kind: 'script', command: 'node', args: ['fix.js'] },
          },
          {
            name: 'remote_search',
            inputSchema: { type: 'object' },
            execution: { kind: 'mcp', server: 'exa', tool: 'web_search_exa' },
          },
        ],
        hooks: [
          { name: 'after-write', kind: 'post-tool', matcher: 'write_file', command: 'node hook.js' },
        ],
        settings: [
          { key: 'strictMode', type: 'boolean', default: false, description: '严格模式' },
          { key: 'level', type: 'enum', default: 'low', enumValues: ['low', 'high'] },
        ],
      },
    });
    expect(parsed.errors).toEqual([]);
    expect(parsed.tools).toHaveLength(2);
    expect(parsed.tools[0].execution).toEqual({ kind: 'script', command: 'node', args: ['fix.js'] });
    expect(parsed.tools[1].execution).toEqual({ kind: 'mcp', server: 'exa', tool: 'web_search_exa' });
    expect(parsed.hooks[0]).toMatchObject({ kind: 'post-tool', matcher: 'write_file' });
    expect(parsed.settings.map((item) => item.id)).toEqual([
      'plugin.demo.strictMode',
      'plugin.demo.level',
    ]);
  });

  it('非法条目 fail-loud 且不拖累同组合法条目', () => {
    const parsed = parsePluginExtendedContributions({
      pluginKey: 'demo',
      origin: 'user',
      contribution: {
        tools: [
          { name: 'bad', inputSchema: { type: 'string' }, execution: { kind: 'script', command: 'x' } },
          { name: 'good', inputSchema: { type: 'object' }, execution: { kind: 'script', command: 'y' } },
        ],
        hooks: 'not-an-array',
        settings: [{ key: 'ok', type: 'boolean', default: true }, { key: '', type: 'string' }],
      },
    });
    expect(parsed.tools).toHaveLength(1);
    expect(parsed.tools[0].name).toBe('good');
    expect(parsed.errors.some((item) => item.includes('inputSchema.type'))).toBe(true);
    expect(parsed.errors).toContain('hooks 必须是数组');
    expect(parsed.settings).toHaveLength(1);
    expect(parsed.errors.some((item) => item.includes('settings.key'))).toBe(true);
  });

  it('未知贡献类型拒绝且只记录错误', () => {
    const parsed = parsePluginExtendedContributions({
      pluginKey: 'demo',
      origin: 'user',
      contribution: {
        tools: [],
        lspServers: { ts: { command: 'x' } },
      },
    });
    expect(parsed.errors.some((item) => item.includes('contribution.lspServers'))).toBe(true);
    expect(parsed.tools).toEqual([]);
  });

  it('插件清单透传原始贡献声明', () => {
    const parsed = parsePluginManifest(
      'demo',
      JSON.stringify({
        name: 'Demo',
        contribution: {
          tools: [{ name: 't', inputSchema: { type: 'object' }, execution: { kind: 'mcp', server: 's', tool: 't' } }],
        },
      }),
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.contribution).toBeTruthy();
  });
});

describe('validateToolArguments', () => {
  const schema = {
    type: 'object',
    properties: { path: { type: 'string' }, limit: { type: 'number' } },
    required: ['path'],
  };

  it('缺少必填返回错误', () => {
    expect(validateToolArguments(schema, {})).toContain('path');
  });

  it('类型不匹配返回错误', () => {
    expect(validateToolArguments(schema, { path: 'a', limit: 'ten' })).toContain('number');
  });

  it('合法参数通过', () => {
    expect(validateToolArguments(schema, { path: 'a', limit: 3 })).toBeNull();
  });
});
