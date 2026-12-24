/**
 * @jest-environment node
 *
 * 对外视觉 MCP 的内存、HTTP、stdio 桥三条真实协议链路集成测试。
 */
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createVisionMcpServer, VISION_MCP_TOOL_SPECS, type VisionMcpHandlers } from '../visionMcp';
import { startVisionMcpHttpServer } from '../visionMcpHttpServer';
import { buildVisionSkillMarkdown, resolveStdioBridgePath } from '../visionSkillPackage';
import { parseSkillContent } from '../../aiRuntime/skills/SkillMetadataParser';

const makeHandlers = (): VisionMcpHandlers & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    listModels: async () => { calls.push('list'); return [{ modelId: 'qwen2-vl-2b', ready: true }]; },
    deployModel: async (input) => { calls.push('deploy:' + (input.modelId ?? 'auto')); return { ok: true, modelId: 'qwen2-vl-2b' }; },
    analyzeImage: async (input) => { calls.push('img:' + input.prompt); return { text: '图中有红色圆形' }; },
    analyzeVideo: async (input) => { calls.push('vid:' + input.videoPath); return { text: '视频背景从红变蓝' }; },
  };
};

describe('本地视觉理解对外 MCP（真实协议集成测试）', () => {
  it('内存协议：列出 4 个工具并调用图片分析', async () => {
    const handlers = makeHandlers();
    const server = createVisionMcpServer(handlers);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(clientTransport);
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toEqual(VISION_MCP_TOOL_SPECS.map((t) => t.name));
    const res = await client.callTool({ name: 'vision_analyze_image', arguments: { prompt: '看形状', imageBase64: 'AAA' } });
    expect(JSON.stringify(res.content)).toContain('红色圆形');
    await client.close();
    await server.close();
  });

  it('HTTP Streamable MCP：真实本地端口连接与停止后释放端口', async () => {
    const handle = await startVisionMcpHttpServer(makeHandlers(), 0);
    const postRpc = async (body: object, headers: Record<string, string> = {}) => {
      const r = await fetch(handle.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
        body: JSON.stringify(body),
      });
      return { status: r.status, text: await r.text(), ctype: r.headers.get('content-type') || '' };
    };
    const init = await postRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'http-test', version: '1' } } });
    expect(init.status).toBe(200);
    expect(init.ctype).toContain('application/json');
    expect(init.text).toContain('local-llm-vision');
    const notif = await postRpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(notif.status).toBe(202);
    const list = await postRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { 'MCP-Protocol-Version': '2024-11-05' });
    expect(list.text).toContain('vision_analyze_video');
    const call = await postRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'vision_analyze_video', arguments: { videoPath: 'D:/a.mp4', prompt: '概括' } } });
    expect(call.text).toContain('视频背景');
    const port = handle.port;
    await handle.stop();
    // 验证端口已经释放，可立即重新监听
    const probe = http.createServer();
    await new Promise<void>((resolve) => probe.listen(port, '127.0.0.1', () => resolve()));
    probe.close();
  });

  it('stdio 桥脚本：外部客户端以 stdio 拉起桥脚本后连到本地 HTTP MCP 服务', async () => {
    const handle = await startVisionMcpHttpServer(makeHandlers(), 0);
    const script = path.resolve(__dirname, '../../../../../resources/local-llm/vision-mcp-stdio.cjs');
    // 前置检查脚本文件存在
    execFileSync('node', ['-e', `require('fs').accessSync(${JSON.stringify(script)})`]);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [script],
      env: { ...process.env, VISION_MCP_URL: handle.url } as Record<string, string>,
    });
    const client = new Client({ name: 'stdio-bridge-test', version: '1.0.0' });
    await client.connect(transport);
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toContain('vision_analyze_image');
    const res = await client.callTool({ name: 'vision_list_models', arguments: {} });
    expect(JSON.stringify(res.content)).toContain('qwen2-vl-2b');
    await client.close();
    await handle.stop();
  }, 30000);

  it('生成的 SKILL.md 能被宿主 SkillMetadataParser 解析且包含工具清单与端口', () => {
    const md = buildVisionSkillMarkdown('http://127.0.0.1:19999/mcp', 'D:\\app\\vision-mcp-stdio.cjs');
    const meta = parseSkillContent(md);
    expect(meta?.name || '').toBeTruthy();
    expect(JSON.stringify(meta)).toContain('local-llm-vision');
    expect(md).toContain('http://127.0.0.1:19999/mcp');
    for (const t of VISION_MCP_TOOL_SPECS) expect(md).toContain(t.name);
  });

  it('打包态 stdio 桥路径包含 resources/local-llm 完整目录，未启动服务时兜底 URL 干净无中文说明', () => {
    const packaged = resolveStdioBridgePath('/app', true, '/res');
    expect(packaged.replace(/\\/g, '/')).toBe('/res/resources/local-llm/vision-mcp-stdio.cjs');
    const dev = resolveStdioBridgePath('/app', false, '/res');
    expect(dev.replace(/\\/g, '/')).toBe('/app/resources/local-llm/vision-mcp-stdio.cjs');
    const md = buildVisionSkillMarkdown(null, '/x.cjs', '/electron');
    expect(md).not.toContain('mcp（请替换');
    expect(md).toContain('ELECTRON_RUN_AS_NODE');
  });

  it('HTTP 非 POST 方法按无状态规范返回 405 提示', async () => {
    const handle = await startVisionMcpHttpServer(makeHandlers(), 0);
    const status = await new Promise<number>((resolve) => {
      http.get(handle.url, (res) => { res.resume(); resolve(res.statusCode || 0); });
    });
    expect(status).toBe(405);
    await handle.stop();
  });

  it('端口冲突时返回明确异常而不静默占用错误端口', async () => {
    const occupied = net.createServer();
    await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', () => resolve()));
    const busyPort = (occupied.address() as net.AddressInfo).port;
    await expect(startVisionMcpHttpServer(makeHandlers(), busyPort)).rejects.toBeTruthy();
    await new Promise<void>((resolve) => occupied.close(() => resolve()));
  });
});
