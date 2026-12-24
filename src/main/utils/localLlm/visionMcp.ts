/**
 * 本地视觉理解对外 MCP 服务工具定义与服务器工厂（供外部 MCP 客户端接入调用）。
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

// 对外 MCP 服务名
export const VISION_MCP_SERVER_NAME = 'local-llm-vision';

// 4 个对外工具的名称与参数说明
export const VISION_MCP_TOOL_SPECS = [
  {
    name: 'vision_list_models',
    description: '列出本地已安装的视觉理解模型（含 mmproj 配对状态与当前加载就绪情况）。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'vision_deploy_model',
    description: '将本地视觉理解模型部署加载到显卡以便推理；不指定 modelId 时自动选择第一个可用视觉模型。',
    inputSchema: {
      type: 'object',
      properties: {
        modelId: { type: 'string', description: '可选的视觉模型 ID（先调用 vision_list_models 查看）' },
      },
    },
  },
  {
    name: 'vision_analyze_image',
    description: '使用本地视觉模型理解一张图片并回答问题。imagePath（服务端机器本地图片绝对路径）与 imageBase64 至少传一个。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '针对图片的问题或分析要求' },
        imagePath: { type: 'string', description: '服务端机器上的本地图片绝对路径（png/jpg/webp 等）' },
        imageBase64: { type: 'string', description: '图片 base64 编码或完整 data URL（与 imagePath 二选一）' },
        modelId: { type: 'string', description: '可选，指定已安装视觉模型 ID' },
        maxTokens: { type: 'number', description: '最大输出 token 数，默认 1024' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'vision_analyze_video',
    description: '使用 ffmpeg 抽取本地视频关键画面帧并调用本地视觉模型理解视频内容、概括事件与时间线。',
    inputSchema: {
      type: 'object',
      properties: {
        videoPath: { type: 'string', description: '服务端机器上的本地视频文件绝对路径（mp4/mkv/mov 等）' },
        prompt: { type: 'string', description: '针对视频内容的分析问题' },
        frameCount: { type: 'number', description: '抽取画面帧数（1-32），默认 8' },
        modelId: { type: 'string', description: '可选，指定已安装视觉模型 ID' },
        maxTokens: { type: 'number', description: '最大输出 token 数，默认 1024' },
      },
      required: ['videoPath', 'prompt'],
    },
  },
] as const;

// 对外工具处理回调（由宿主视觉服务实现并注入）
export interface VisionMcpHandlers {
  listModels: () => Promise<unknown>;
  deployModel: (input: { modelId?: string }) => Promise<unknown>;
  analyzeImage: (input: {
    prompt: string;
    imagePath?: string;
    imageBase64?: string;
    modelId?: string;
    maxTokens?: number;
  }) => Promise<unknown>;
  analyzeVideo: (input: {
    videoPath: string;
    prompt: string;
    frameCount?: number;
    modelId?: string;
    maxTokens?: number;
  }) => Promise<unknown>;
}

// 创建对外视觉理解 MCP Server 实例
export function createVisionMcpServer(handlers: VisionMcpHandlers): Server {
  const server = new Server(
    { name: VISION_MCP_SERVER_NAME, version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: VISION_MCP_TOOL_SPECS.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema as unknown as Record<string, unknown>,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = req.params.name;
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;
    try {
      let out: unknown;
      if (name === 'vision_list_models') {
        out = await handlers.listModels();
      } else if (name === 'vision_deploy_model') {
        out = await handlers.deployModel({
          modelId: typeof args.modelId === 'string' && args.modelId.trim() ? args.modelId.trim() : undefined,
        });
      } else if (name === 'vision_analyze_image') {
        if (typeof args.prompt !== 'string' || !args.prompt.trim()) throw new Error('缺少必填参数 prompt');
        if (!args.imagePath && !args.imageBase64) throw new Error('必须提供 imagePath 或 imageBase64 其中之一');
        out = await handlers.analyzeImage({
          prompt: args.prompt,
          imagePath: typeof args.imagePath === 'string' ? args.imagePath : undefined,
          imageBase64: typeof args.imageBase64 === 'string' ? args.imageBase64 : undefined,
          modelId: typeof args.modelId === 'string' ? args.modelId : undefined,
          maxTokens: typeof args.maxTokens === 'number' ? args.maxTokens : undefined,
        });
      } else if (name === 'vision_analyze_video') {
        if (typeof args.videoPath !== 'string' || !args.videoPath.trim()) throw new Error('缺少必填参数 videoPath');
        if (typeof args.prompt !== 'string' || !args.prompt.trim()) throw new Error('缺少必填参数 prompt');
        out = await handlers.analyzeVideo({
          videoPath: args.videoPath,
          prompt: args.prompt,
          frameCount: typeof args.frameCount === 'number' ? args.frameCount : undefined,
          modelId: typeof args.modelId === 'string' ? args.modelId : undefined,
          maxTokens: typeof args.maxTokens === 'number' ? args.maxTokens : undefined,
        });
      } else {
        return { content: [{ type: 'text' as const, text: `未知工具：${name}` }], isError: true };
      }
      const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
      return { content: [{ type: 'text' as const, text }] };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { content: [{ type: 'text' as const, text: `视觉工具执行失败：${message}` }], isError: true };
    }
  });

  return server;
}
