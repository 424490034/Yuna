// info grab_image：图片直链落盘（Referer 推断 + 格式识别 + WebP 转码 + 缩放）
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveYunaDirs, loadVendor } from '../runtime';

// info 注册 grab_image 工具
export function registerGrabImageTool(server: McpServer): void {
  server.tool(
    'grab_image',
    '把网上的一张图抓到本地：按图床带 Referer 下载（贴吧/B站/知乎没 Referer 会 403）、按魔数认格式、webp 转 jpg/png、超长边缩放，返回本地路径。' +
      '返回的路径可直接交给文件/图片类工具继续处理；渠道会话里也可交给 send_file_to_channel 发出去。默认缩到 300px 长边；照片/大图传 edge=1000；不缩传 edge=0。',
    {
      url: z.string().describe('图片直链（http/https）'),
      edge: z.number().int().min(0).optional().describe('长边目标像素，默认 300；0 = 不缩（webp 仍会转码）'),
      referer: z.string().optional().describe('覆盖自动推断的 Referer（默认按图床域名给）'),
    },
    async (args) => {
      const { grab } = await loadVendor();
      const { mediaDir } = resolveYunaDirs();
      try {
        const got = await grab.grabImage(args.url, {
          mediaDir,
          ...(args.edge === undefined ? {} : { edge: args.edge }),
          ...(args.referer ? { referer: args.referer } : {}),
        });
        const size = got.width && got.height ? `${got.width}×${got.height} · ` : '';
        const lines = [
          `抓到本地了：${got.path}`,
          `${size}${got.ext} · ${Math.max(1, Math.round(got.bytes / 1024))}KB${got.resized ? '（已缩小）' : ''}`,
        ];
        if (got.note) lines.push(`备注：${got.note}`);
        lines.push('', '接下来：把上面那条路径原样交给 send_file_to_channel 或后续图片工具，正文写你自己的话，别把路径写进回复。');
        return { content: [{ type: 'text' as const, text: lines.join('\n') }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `这张图没抓下来：${message}。换个链接或换一张候选再试。` }],
          isError: true,
        };
      }
    },
  );
}
