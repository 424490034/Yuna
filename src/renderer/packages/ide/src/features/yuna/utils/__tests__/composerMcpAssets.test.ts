// info MCP 提示模板/资源菜单测试：命名去重、内容拍平与取回失败分支
import {
  mcpAssetsToSlashMenuEntries,
  mcpPromptContentToText,
  mcpResourceContentToText,
  parseMcpPromptTokens,
  type McpAssetSource,
} from '../../../../../../agent-chat/src/utils/composerMcpAssets';
import { filterSlashMenuEntries } from '../../../../../../agent-chat/src/utils/composerSlashCommands';

/** 构造 server 资源替身 */
function source(overrides: Partial<McpAssetSource> = {}): McpAssetSource {
  return {
    serverId: 'srv-1',
    serverName: 'GitHub',
    prompts: [],
    resources: [],
    ...overrides,
  };
}

describe('mcpAssetsToSlashMenuEntries', () => {
  it('提示模板与资源分别生成带 server 前缀的菜单名', () => {
    const entries = mcpAssetsToSlashMenuEntries([
      source({
        prompts: [{ name: 'review', description: '代码评审' }],
        resources: [{ uri: 'file:///a.md', name: 'Style Guide' }],
      }),
    ]);
    expect(entries.map((entry) => entry.name)).toEqual([
      'mcp:github:review',
      'mcp:github:style-guide',
    ]);
    expect(entries[0]?.insert).toEqual({
      type: 'mcp-prompt',
      serverId: 'srv-1',
      serverName: 'GitHub',
      promptName: 'review',
    });
    expect(entries[1]?.insert).toEqual({
      type: 'mcp-resource',
      serverId: 'srv-1',
      serverName: 'GitHub',
      uri: 'file:///a.md',
    });
  });

  it('跨 server 同名仅保留首个', () => {
    const entries = mcpAssetsToSlashMenuEntries([
      source({ prompts: [{ name: 'review' }] }),
      source({ serverId: 'srv-2', serverName: 'GitHub', prompts: [{ name: 'review' }] }),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.insert.type).toBe('mcp-prompt');
  });

  it('空名称条目丢弃', () => {
    const entries = mcpAssetsToSlashMenuEntries([
      source({ prompts: [{ name: '   ' }], resources: [{ uri: '' }] }),
    ]);
    expect(entries).toEqual([]);
  });
});

describe('MCP 提示参数输入', () => {
  it('查询带位置参数时仍保留对应菜单项', () => {
    const entries = mcpAssetsToSlashMenuEntries([
      source({ prompts: [{ name: 'review', description: '代码评审' }] }),
    ]);
    expect(filterSlashMenuEntries(entries, 'mcp:github:review src/app.ts')).toHaveLength(1);
  });

  it('提取命令名之后的 token 并支持 key=value 与引号外空白', () => {
    expect(parseMcpPromptTokens('mcp:github:review src/app.ts mode=strict', 'mcp:github:review')).toEqual([
      'src/app.ts',
      'mode=strict',
    ]);
    expect(parseMcpPromptTokens('mcp:github:review', 'mcp:github:review')).toEqual([]);
    expect(parseMcpPromptTokens('mcp:github:reviewx tail', 'mcp:github:review')).toEqual([]);
  });

  it('引号内空白不切分且去除引号', () => {
    expect(
      parseMcpPromptTokens('mcp:github:review "src/my file.ts" mode="strict x"', 'mcp:github:review'),
    ).toEqual(['src/my file.ts', 'mode=strict x']);
    expect(
      parseMcpPromptTokens("mcp:github:review 'a b'", 'mcp:github:review'),
    ).toEqual(['a b']);
  });

  it('未闭合引号把剩余内容作为单个 token', () => {
    expect(parseMcpPromptTokens('mcp:github:review "src/app.ts tail', 'mcp:github:review')).toEqual([
      'src/app.ts tail',
    ]);
  });
});

describe('mcpPromptContentToText', () => {
  it('多段文本按顺序拼接', () => {
    expect(
      mcpPromptContentToText({
        messages: [
          { role: 'user', content: { type: 'text', text: '第一段' } },
          { role: 'assistant', content: '第二段' },
        ],
      }),
    ).toBe('第一段\n\n第二段');
  });

  it('无文本段返回 null（取回失败分支）', () => {
    expect(mcpPromptContentToText({ messages: [{ role: 'user', content: { type: 'image' } }] })).toBeNull();
    expect(mcpPromptContentToText(null)).toBeNull();
    expect(mcpPromptContentToText({ messages: [] })).toBeNull();
  });
});

describe('mcpResourceContentToText', () => {
  it('优先取顶层 text', () => {
    expect(mcpResourceContentToText({ text: '内容' })).toBe('内容');
  });

  it('回退 contents 文本段', () => {
    expect(
      mcpResourceContentToText({ contents: [{ text: 'A' }, { blob: 'x' }, { text: 'B' }] }),
    ).toBe('A\n\nB');
  });

  it('无非文本段返回 null', () => {
    expect(mcpResourceContentToText({ contents: [{ blob: 'x' }] })).toBeNull();
    expect(mcpResourceContentToText('')).toBeNull();
  });
});
