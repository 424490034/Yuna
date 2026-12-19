// info systemPromptAssembly 单测：#14 组装总入口（块数组语义 / 上下文文件包含去重 / append 合成 / 预算断路）
import {
  assembleSystemPromptBlocks,
  composeAppendPrompt,
  type SystemPromptAssemblyInput,
} from '../systemPromptAssembly';

// info 构造块级输入（与 ideChatService 装配产物同形的测试夹具）
function baseInput(overrides: Partial<SystemPromptAssemblyInput> = {}): SystemPromptAssemblyInput {
  return {
    stableBlocks: [],
    volatileBlocks: [],
    ...overrides,
  };
}

describe('systemPromptAssembly composeAppendPrompt', () => {
  it('仅生成段时返回生成段拼接', () => {
    expect(composeAppendPrompt(['a', 'b'])).toBe('a\n\nb');
  });

  it('仅用户追加段时原样返回；空白段视为无', () => {
    expect(composeAppendPrompt([], 'user append')).toBe('user append');
    expect(composeAppendPrompt([], '   ')).toBeUndefined();
  });

  it('双段并存时用户追加段独立分区（生成段在前）', () => {
    const out = composeAppendPrompt(['gen'], 'user append') ?? '';
    expect(out).toContain('gen');
    expect(out).toContain('user append');
    expect(out.indexOf('gen')).toBeLessThan(out.indexOf('user append'));
  });

  it('空输入返回 undefined', () => {
    expect(composeAppendPrompt([])).toBeUndefined();
  });
});

describe('systemPromptAssembly 块数组组装', () => {
  it('稳定段与易变段分列：systemPrompt 块数组按稳定在前拼合', () => {
    const result = assembleSystemPromptBlocks(baseInput({
      stableBlocks: ['<skills>索引</skills>', '规则全文块'],
      volatileBlocks: ['显式触发正文'],
    }));
    expect(result.systemPrompt).toEqual(['<skills>索引</skills>', '规则全文块', '显式触发正文']);
    expect(result.systemAppendStable).toBe('<skills>索引</skills>\n\n规则全文块');
    expect(result.systemAppend).toBe('显式触发正文');
  });

  it('空段产出 null 与空数组（零注入）', () => {
    const result = assembleSystemPromptBlocks(baseInput());
    expect(result.systemPrompt).toEqual([]);
    expect(result.systemAppend).toBeNull();
    expect(result.systemAppendStable).toBeNull();
    expect(result.turnContextBlocks).toEqual([]);
  });

  it('预算断路：稳定段超预算丢弃尾部块并插警告行（首段恒保留）', () => {
    const big = 'A'.repeat(200);
    const result = assembleSystemPromptBlocks(baseInput({
      stableBlocks: [big, big, big, big],
      budgetBytes: 300,
    }));
    expect(result.systemAppendStable).toContain('A'.repeat(200));
    expect(result.systemAppendStable).toContain('预算');
  });

  it('轮次块顺序固定：技能正文 → git → 目录指针 → 魔法提示 → 记忆', () => {
    const result = assembleSystemPromptBlocks(baseInput({
      turnContext: {
        skillPromptMessage: '技能正文块',
        gitBlock: 'git 快照块',
        magicNotice: '魔法提示块',
        memoryDeveloperBlock: '记忆块',
      },
      dirContextEntries: ['docs/AGENTS.md'],
    }));
    const blocks = result.turnContextBlocks;
    expect(blocks).toEqual(['技能正文块', 'git 快照块', expect.stringContaining('docs/AGENTS.md'), '魔法提示块', '记忆块']);
  });

  it('空轮次块不产出空串（trim 过滤）', () => {
    const result = assembleSystemPromptBlocks(baseInput({
      turnContext: { gitBlock: '  ' },
    }));
    expect(result.turnContextBlocks).toEqual([]);
  });
});

describe('systemPromptAssembly 上下文文件承载（#4 运行时消费）', () => {
  it('被稳定段包含的上下文文件剔除，不重复渲染（字节零新增）', () => {
    const agentsBody = '项目规范正文段落一\n\n项目规范正文段落二';
    const result = assembleSystemPromptBlocks(baseInput({
      stableBlocks: [`#### Rule: AGENTS.md\n\n${agentsBody}`],
      contextFiles: [{ path: 'AGENTS.md', content: agentsBody, depth: 0 }],
    }));
    // info 同口径正文已在规则全文块注入 → 上下文文件块剔除为零新增
    expect(result.contextFilesBlock).toBeNull();
    expect(result.systemPrompt).toEqual([`#### Rule: AGENTS.md\n\n${agentsBody}`]);
  });

  it('未被包含的新文件渲染为上下文文件块并置稳定段头部', () => {
    const result = assembleSystemPromptBlocks(baseInput({
      stableBlocks: ['既有稳定块'],
      contextFiles: [{ path: 'docs/extra.md', content: '额外指令正文', depth: 1 }],
    }));
    expect(result.contextFilesBlock).toContain('额外指令正文');
    expect(result.systemPrompt[0]).toContain('额外指令正文');
    expect(result.systemPrompt[1]).toBe('既有稳定块');
  });

  it('上下文文件间段落包含去重：深层重复文件剔除（dedupeContainedContextFiles 承接）', () => {
    const shared = '重复段落一\n\n重复段落二';
    const result = assembleSystemPromptBlocks(baseInput({
      contextFiles: [
        { path: 'sub/outer.md', content: shared, depth: 2 },
        { path: 'AGENTS.md', content: shared, depth: 0 },
      ],
    }));
    // info 深层文件被根级文件按段落包含 → 只渲染根级一份
    expect(result.contextFilesBlock).toContain('AGENTS.md');
    expect(result.contextFilesBlock).not.toContain('sub/outer.md');
  });

  it('空上下文文件清单零产出', () => {
    const result = assembleSystemPromptBlocks(baseInput({ contextFiles: [] }));
    expect(result.contextFilesBlock).toBeNull();
  });
});

describe('systemPromptAssembly MCP 自述指令段', () => {
  it('指令条目进入动态尾并带横幅', () => {
    const result = assembleSystemPromptBlocks(
      baseInput({
        mcpServerInstructions: [{ serverName: 'alpha', instructions: 'use carefully' }],
      }),
    );
    // info MCP 自述指令不得进入缓存头稳定段：连接/重连只重建动态尾
    expect(result.systemAppendStable ?? '').not.toContain('## MCP Server Instructions');
    expect(result.systemAppend).toContain('## MCP Server Instructions');
    expect(result.systemAppend).toContain('### alpha');
    expect(result.systemAppend).toContain('use carefully');
  });

  it('无指令条目不产出 MCP 段', () => {
    const result = assembleSystemPromptBlocks(baseInput({ mcpServerInstructions: [] }));
    expect(result.systemAppendStable ?? '').not.toContain('## MCP Server Instructions');
    expect(result.systemAppend ?? '').not.toContain('## MCP Server Instructions');
  });
});
