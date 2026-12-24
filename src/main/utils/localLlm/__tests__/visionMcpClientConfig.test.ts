import { mergeMcpServerIntoJsonText, resolveVisionMcpClientConfigPath } from '../visionMcpClientConfig';

describe('visionMcpClientConfig 配置路径与合并', () => {
  it('Windows 与 macOS 的 Claude Desktop 配置路径正确', () => {
    const win = resolveVisionMcpClientConfigPath('claude-desktop', { homeDir: 'C:/Users/a', platform: 'win32', appData: 'C:/Users/a/AppData/Roaming' });
    expect(win.replace(/\\/g, '/')).toBe('C:/Users/a/AppData/Roaming/Claude/claude_desktop_config.json');
    const mac = resolveVisionMcpClientConfigPath('claude-desktop', { homeDir: '/Users/a', platform: 'darwin' });
    expect(mac.replace(/\\/g, '/')).toBe('/Users/a/Library/Application Support/Claude/claude_desktop_config.json');
  });

  it('合并时保留其它 mcpServers 键，且不覆盖根级其它字段', () => {
    const raw = JSON.stringify({ mcpServers: { other: { command: 'x' } }, theme: 'dark' });
    const out = JSON.parse(mergeMcpServerIntoJsonText(raw, 'local-llm-vision', { type: 'http', url: 'http://127.0.0.1:19321/mcp' }));
    expect(out.mcpServers.other).toEqual({ command: 'x' });
    expect(out.mcpServers['local-llm-vision'].url).toBe('http://127.0.0.1:19321/mcp');
    expect(out.theme).toBe('dark');
  });

  it('原配置损坏时抛错拒绝覆盖', () => {
    expect(() => mergeMcpServerIntoJsonText('{broken', 'k', {})).toThrow('不是合法 JSON');
  });
});
