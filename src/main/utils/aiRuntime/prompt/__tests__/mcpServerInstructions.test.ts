// info MCP server 自述指令收集与渲染单测：横幅/排序/截断/控制字符/空清单
import {
  collectMcpServerInstructions,
  renderMcpServerInstructionsBlock,
} from '../mcpServerInstructions';
import { McpClientRuntime } from '../../mcp/McpClientRuntime';

jest.mock('../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getServerInstructions: jest.fn() },
}));

describe('renderMcpServerInstructionsBlock', () => {
  it('空清单返回 null', () => {
    expect(renderMcpServerInstructionsBlock([])).toBeNull();
  });

  it('过滤空白条目不产出块', () => {
    expect(
      renderMcpServerInstructionsBlock([{ serverName: '  ', instructions: 'x' }]),
    ).toBeNull();
  });

  it('按 server 名排序并带横幅', () => {
    const out =
      renderMcpServerInstructionsBlock([
        { serverName: 'zeta', instructions: 'z' },
        { serverName: 'alpha', instructions: 'a' },
      ]) ?? '';
    expect(out).toContain('## MCP Server Instructions');
    expect(out.indexOf('### alpha')).toBeLessThan(out.indexOf('### zeta'));
  });

  it('超长指令截断并追加标记', () => {
    const longText = 'x'.repeat(4100);
    const out = renderMcpServerInstructionsBlock([{ serverName: 'big', instructions: longText }]) ?? '';
    expect(out).toContain('[truncated]');
    expect(out.length).toBeLessThan(longText.length + 200);
  });

  it('统一换行并剔除控制字符', () => {
    const out =
      renderMcpServerInstructionsBlock([
        { serverName: 'ctrl', instructions: 'line1\r\nline2\u0001' },
      ]) ?? '';
    expect(out).toContain('line1\nline2');
    expect(out).not.toContain('\u0001');
  });
});

describe('collectMcpServerInstructions', () => {
  it('把运行时映射转成条目数组', () => {
    const getServerInstructions = McpClientRuntime.getServerInstructions as jest.Mock;
    getServerInstructions.mockReturnValue(new Map([['alpha', 'use me']]));
    expect(collectMcpServerInstructions()).toEqual([
      { serverName: 'alpha', instructions: 'use me' },
    ]);
  });

  it('运行时空映射返回空数组', () => {
    const getServerInstructions = McpClientRuntime.getServerInstructions as jest.Mock;
    getServerInstructions.mockReturnValue(new Map());
    expect(collectMcpServerInstructions()).toEqual([]);
  });
});
