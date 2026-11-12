/**
 * @jest-environment node
 */
// info 内置视频理解/内容聚合 MCP server 冒烟测试：
// info 验证 vendor 模块动态加载、工具注册、probe/outline（纯文本路径）端到端可调
// info 不依赖网络与 ffmpeg（仅接线验证；真实解码由设置页启用后人工验证）
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';

describe('内置 MCP server 冒烟（video-vision / feed-scroll）', () => {
  it(
    'video-vision server 注册 5 个工具且 video_probe 可端到端调用（无 ffmpeg 时返回明确错误文本而非崩溃）',
    async () => {
      const { createVideoVisionServer } = await import('../videoVision/index');
      const server = createVideoVisionServer();
      const client = new Client({ name: 'test-client', version: '0.0.1' });
      const [clientT, serverT] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverT), client.connect(clientT)]);

      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual(
        ['video_outline', 'video_probe', 'video_read', 'video_storyboard', 'video_zoom'].sort(),
      );

      // info probe 对不存在文件应返回错误文本（vendor 把一切失败包成 text），不抛 MCP 异常
      const result = await client.callTool({ name: 'video_probe', arguments: { input: 'Z:/__no_such_file__.mp4' } });
      const text = JSON.stringify(result);
      expect(text).toContain('video error');

      await client.close();
      await server.close();
    },
    30_000,
  );

  it(
    'feed-scroll server 注册 6 个完整版工具（含 feed_share/feed_watch）且 feed_history 可端到端调用',
    async () => {
      const { createFeedScrollServer } = await import('../feedScroll/index');
      const server = createFeedScrollServer();
      const client = new Client({ name: 'test-client', version: '0.0.1' });
      const [clientT, serverT] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverT), client.connect(clientT)]);

      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual(
        ['feed_history', 'feed_read', 'feed_scroll', 'feed_share', 'feed_watch', 'grab_image'].sort(),
      );

      // info history 读取空账本（测试环境 userData 隔离）应正常返回文本
      const result = await client.callTool({ name: 'feed_history', arguments: {} });
      const text = JSON.stringify(result);
      expect(text).toContain('分享过');

      await client.close();
      await server.close();
    },
    30_000,
  );
});
