// info VideoVision 内置 MCP Server
// info 视频理解工具族（接触表/文字地图/讲座 OCR/B站直读），核心实现 vendor 自
// info dsh-video-vision（MIT，vendor/ 目录基本原样保留；第三方声明见 THIRD_PARTY_NOTICES.md）
// info vendor 兼容补丁（均标注 YUNA-PATCH(cjs-compat)，不改逻辑语义）：
// info   1. import.meta / 顶层 await → CJS 宿主兼容（__dirname / async IIFE）
// info   2. ffmpeg/ffprobe 经 FFMPEG_PATH/FFPROBE_PATH 环境变量指向 yuna 打包的二进制（包装层注入）
// info 本文件为薄包装：dsh 工具调用面适配为 MCP server 工具（zod schema + InMemory transport）
// info 图片经 MCP content 返回（base64 image part），文本索引经 text part 返回

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { resolveFfmpegRuntime } from '../../../../node/ffmpegResolver';
import { OCR_BATCH_SCRIPT } from './ocrScript';

// info vendor 核心入口（原生 ESM JS；动态 import 保持 builtins 惰性加载约定）
const importVendor = (): Promise<typeof import('./vendor/index.js')> =>
  import('./vendor/index.js') as Promise<typeof import('./vendor/index.js')>;

// info Windows OCR 脚本只写一次：显式 DSH_OCR_SCRIPT 优先，否则把内嵌脚本落到临时目录
let ocrScriptReady: Promise<void> | null = null;

/** 落盘内嵌的 ocr-batch.ps1（asar 内脚本无法被 PowerShell 直接执行） */
async function installOcrScript(): Promise<void> {
  if (process.env.DSH_OCR_SCRIPT) {
    return;
  }
  const dir = path.join(os.tmpdir(), 'yuna-video-vision');
  const file = path.join(dir, 'ocr-batch.ps1');
  try {
    const current = await readFile(file, 'utf8');
    if (current === OCR_BATCH_SCRIPT) {
      process.env.DSH_OCR_SCRIPT = file;
      return;
    }
  } catch {
    // info 脚本不存在或不可读：走下面的重写流程
  }
  await mkdir(dir, { recursive: true });
  await writeFile(file, OCR_BATCH_SCRIPT, 'utf8');
  process.env.DSH_OCR_SCRIPT = file;
}

/** 确保 DSH_OCR_SCRIPT 在 vendor 加载前就绪（非 Windows 直接跳过） */
function ensureOcrScript(): Promise<void> {
  if (process.platform !== 'win32') {
    return Promise.resolve();
  }
  if (!ocrScriptReady) {
    // info 脚本落盘失败不阻断非 OCR 工具，vendor 会在 video_read 时给出明确原因
    ocrScriptReady = installOcrScript().catch((error) => {
      aiLogger.warn(`[VideoVision] Windows OCR 脚本落盘失败：${String(error?.message ?? error)}`);
    });
  }
  return ocrScriptReady;
}

// info ffmpeg/ffprobe 统一由 ffmpegResolver 解析（环境变量 -> Filee 转换内核 -> 历史内置 -> 系统 PATH）
// info 仅在 vendor 自身发现链落空时作为兜底注入

// info vendor 层图片附件最小形状（{ data: Buffer, name: string }）
interface VendorImage {
  data: Buffer;
  name: string;
}

// info vendor 工具统一返回值（{ text, images }）
interface VendorToolResult {
  text: string;
  images: VendorImage[];
}

// info vendor attachments 注入：MCP 模式无 ctx.attachments，图片直接随结果返回（不再二次落盘）
function makeVendorAttachments(collector: VendorImage[]): {
  saveImage: (input: { data: Buffer; mediaType: string; name: string }) => Promise<{ kind: string }>;
} {
  return {
    saveImage: async (input) => {
      collector.push({ data: input.data, name: input.name });
      return { kind: 'image-ref' };
    },
  };
}

/**
 * 创建视频理解内置 MCP Server
 * @returns MCP server 实例（registry 经 InMemory transport 挂载）
 */
export function createVideoVisionServer(): McpServer {
  const server = new McpServer(
    { name: 'video-vision', version: '1.4.5' },
    { capabilities: { tools: {} } },
  );

  // info 五个工具共用一套调用骨架：vendor 动态加载 + env 注入 + 图片收集
  const runVendorTool = async (
    tool: 'storyboard' | 'zoom' | 'read' | 'outline' | 'probe',
    args: Record<string, unknown>,
  ): Promise<ReturnType<typeof toMcpResult>> => {
    // info OCR 脚本先落盘，vendor 的 ocr.js 在模块加载期读取 DSH_OCR_SCRIPT
    await ensureOcrScript();
    const vendor = await importVendor();
    // info 二进制兜底：vendor 发现链（env → PATH → 系统目录）优先，落空时注入解析器结果
    const runtime = resolveFfmpegRuntime();
    if (!process.env.FFMPEG_PATH && runtime.ffmpegPath) {
      process.env.FFMPEG_PATH = runtime.ffmpegPath;
    }
    if (!process.env.FFPROBE_PATH && runtime.ffprobePath) {
      process.env.FFPROBE_PATH = runtime.ffprobePath;
    }
    const images: VendorImage[] = [];
    const vendorCtx = {
      effect: () => () => undefined,
      tools: { register: () => () => undefined },
      attachments: makeVendorAttachments(images),
    };
    let result: VendorToolResult;
    // info 全部五个工具统一走 apply() 注册路径：vendor 内部把 probe/outline/storyboard/zoom/read
    // info 的 handler 统一接线（含二进制解析 ensureBinaries 与图片附件收集），probe 无特殊分支
    {
      const registered: Array<{ name?: string; execute?: (args: Record<string, unknown>, exec?: unknown) => Promise<VendorToolResult> }> = [];
      const vendorTools = {
        register: (spec: { name?: string; execute?: (args: Record<string, unknown>, exec?: unknown) => Promise<VendorToolResult> }) => {
          registered.push(spec);
          return () => undefined;
        },
      };
      await vendor.apply({ ...vendorCtx, tools: vendorTools });
      const want = tool === 'probe' ? 'video_probe'
        : tool === 'storyboard' ? 'video_storyboard'
        : tool === 'zoom' ? 'video_zoom'
        : tool === 'read' ? 'video_read'
        : 'video_outline';
      const spec = registered.find((item) => item.name === want);
      if (!spec?.execute) {
        throw new Error(`vendor tool ${want} not registered`);
      }
      result = await spec.execute(args, {});
    }
    return toMcpResult(result, images);
  };

  // info vendor 结果 → MCP content（收集到的图片 base64 + 文本）
  function toMcpResult(result: VendorToolResult, images: VendorImage[]): {
    content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>;
    isError?: boolean;
  } {
    const content: Array<
      { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
    > = [];
    for (const image of images) {
      content.push({
        type: 'image',
        data: Buffer.from(image.data).toString('base64'),
        mimeType: 'image/png',
      });
    }
    content.push({ type: 'text', text: result.text });
    return { content };
  }

  // info 公共 input 参数 schema（vendor 原描述压缩为 MCP describe）
  const INPUT_DESC =
    '视频输入：文件绝对路径、ffmpeg 可直接拉取的 http(s) 媒体直链，或 B站链接（bilibili.com/video/BV…、裸 BV 号、av 号或 b23.tv 短链）。' +
    'B站链接首次使用时解析并缓存下载。';

  // info video_probe：容器元数据 + 阅读计划（不解码任何帧）
  server.tool(
    'video_probe',
    '读取视频容器元数据而不解码任何帧：时长、分辨率、帧率、音轨、字幕轨、阅读计划与 storyboard 成本预估。不了解视频时长时先调用此工具。',
    { input: z.string().describe(INPUT_DESC) },
    async (args) => runVendorTool('probe', args),
  );

  // info video_outline：全文件文字地图（零视觉 token）
  server.tool(
    'video_outline',
    '把整个视频读成文字地图再决定在哪里花图片预算：等分窗口逐行给出切换数、语音占比、强度条与标签（busy/talk/static/text/quiet/dark），' +
    '并推荐最值得打开的窗口。不渲染任何图片，零视觉 token。',
    {
      input: z.string().describe(INPUT_DESC),
      windows: z.number().int().min(4).max(60).optional().describe('等分窗口数（4-60，默认 24）'),
      top: z.number().int().min(1).max(8).optional().describe('watch first 推荐窗口数（1-8，默认 3）'),
    },
    async (args) => runVendorTool('outline', args),
  );

  // info video_storyboard：接触表 + 时间码索引
  server.tool(
    'video_storyboard',
    '通过观察来理解视频：对整个文件（或指定窗口）采样，返回一张自动贴齐切换点的接触表图片 + 把每个格子绑定到时间码的文字索引。' +
    '适用于画面即内容的场景：动作、人脸、构图、节奏、连续性。屏幕文字为主的文件（讲座/录屏/字幕卡）请改用 video_read。',
    {
      input: z.string().describe(INPUT_DESC),
      start: z.number().optional().describe('窗口起点（秒，默认 0）'),
      end: z.number().optional().describe('窗口终点（秒，默认文件结尾）'),
      duration: z.number().optional().describe('窗口时长（秒）；与 end 二选一'),
      detail: z.enum(['low', 'auto', 'high']).optional().describe('low=≤6 格快速总览；auto=默认≤20 格；high=≤28 格密集剪辑'),
      cells: z.number().int().min(1).max(24).optional().describe('强制精确格数（1-24），覆盖 detail'),
      pick: z.enum(['sharp', 'middle']).optional().describe('shot 内取帧策略：sharp=最清晰帧（默认），middle=中间帧'),
      dedupe: z.enum(['shots', 'global']).optional().describe('重复画面折叠范围：shots=仅 shot 内折叠（默认），global=跨切换也折叠'),
      transcriptFile: z.string().optional().describe('已有字幕文件路径（SRT/VTT/JSON），优先于内嵌字幕轨与语音识别'),
      textOnly: z.boolean().optional().describe('仅返回文字索引：无图片、不解码，长视频分页零图片成本'),
      cellRange: z.array(z.number()).length(2).optional().describe('配合 textOnly：列出 [首, 尾] 的 1 起始格子序号'),
    },
    async (args) => runVendorTool('storyboard', args),
  );

  // info video_zoom：短窗口大格子细看
  server.tool(
    'video_zoom',
    '细看视频的一小段窗口：少量大格子（默认 3 格；cells=1 时返回整帧）。在 video_storyboard 之后对某个瞬间需要真实细节时使用——' +
    '读屏幕文字、识别人脸、确认特效与物体。窗口宜短（几秒到约 20 秒）。',
    {
      input: z.string().describe(INPUT_DESC),
      start: z.number().optional().describe('窗口起点（秒）'),
      end: z.number().optional().describe('窗口终点（秒）'),
      duration: z.number().optional().describe('窗口时长（秒，默认 20）'),
      cells: z.number().int().min(1).max(9).optional().describe('格子数（1-9，默认 3）；1 返回单张全分辨率帧'),
      at: z.number().optional().describe('cells=1 时：精确抓取时间戳（默认窗口中点）'),
      detail: z.enum(['high', 'ultra']).optional().describe('像素预算：ultra（默认）把单图 token 上限花在更少更大的格子上'),
    },
    async (args) => runVendorTool('zoom', args),
  );

  // info video_read：讲座/录屏 OCR 成带时间戳文本
  server.tool(
    'video_read',
    '把视频读成带时间戳的文本文档而非图片：讲座、幻灯片、录屏、字幕演讲等屏幕文字为主的内容首选。' +
    '每个独立画面被识别、近重复画面合并，返回 [mm:ss] 文本行 + 标题大纲；两小时幻灯片约 20k 字符，成本远低于一张封顶图片。' +
    '对画面即内容的文件（游戏/电影/运动）请改用 video_storyboard。纯音频文件（mp3/m4a/wav）按字幕轨或 transcriptFile 转写。' +
    '无可用 OCR 引擎时会明确说明（Windows 内置引擎或 PATH 上的 tesseract）。',
    {
      input: z.string().describe(INPUT_DESC),
      start: z.number().optional().describe('窗口起点（秒，默认 0）'),
      end: z.number().optional().describe('窗口终点（秒，默认文件结尾）'),
      maxScreens: z.number().int().min(3).max(400).optional().describe('独立画面读取上限（3-400，默认 400）；快速略读可调低'),
      transcriptFile: z.string().optional().describe('已有字幕文件路径（SRT/VTT/JSON）；纯音频无 ASR 引擎时的唯一读取来源'),
      out: z.string().optional().describe('把结果写入该路径：.srt/.vtt 为字幕文件，其余扩展名为 [mm:ss] 文本行；父目录自动创建'),
    },
    async (args) => runVendorTool('read', args),
  );

  aiLogger.info('[VideoVision] 内置视频理解 MCP server 已创建（5 工具）');
  return server;
}
