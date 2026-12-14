// info Filee 内置 MCP Server
// info 文件转换工具族：依托 filee-cli（KnifeLemon/Filee，MIT）提供 263+ 格式离线转换
// info CLI 未安装时工具返回引导信息；任务异步执行，taskId 轮询进度

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import {
  getFileeCliSnapshot,
  startFileeDownload,
} from '../../../../filee/CliManager';
import {
  getFileeTask,
  listFileeTasks,
  submitFileeConvert,
  cancelFileeTask,
  submitFileeWatch,
} from '../../../../filee/FileeTaskManager';
import {
  buildPdfMergeArgs,
  buildPdfSplitArgs,
  buildPdfCompressArgs,
  buildExtractArchiveArgs,
  buildCreateArchiveArgs,
  buildFormatsArgs,
} from '../../../../filee/cliArgs';
import { resolveFileeCliPath } from '../../../../filee/CliManager';
import { runFileeCli } from './runner';
import { FILEE_FORMAT_MATRIX } from './formatMatrix';

// info 工具通用响应结构（text + 结构化 JSON）
function jsonResult(data: unknown): { content: [{ type: 'text'; text: string }] } {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

// info CLI formats --json 输出解析（动态格式清单，可按扩展名过滤）
// info 结构：{ formats: [{ id, name, category, extensions: string[], writable }] }
export function parseFormatsJson(
  stdout: string,
  filter?: string,
): Array<{ id: string; name: string; category: string; extensions: string[] }> | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { formats?: unknown }).formats)) {
      return null;
    }
    const raw = (parsed as { formats: Array<Record<string, unknown>> }).formats;
    const formats = raw
      .filter((f) => typeof f.id === 'string' && Array.isArray(f.extensions))
      .map((f) => ({
        id: String(f.id),
        name: String(f.name ?? f.id),
        category: String(f.category ?? 'other'),
        extensions: (f.extensions as unknown[]).filter((e): e is string => typeof e === 'string'),
      }));
    if (!filter) return formats;
    return formats.filter((f) => f.extensions.includes(filter));
  } catch {
    return null;
  }
}

// info CLI 未就绪时的引导信息
function cliNotReady(): { content: [{ type: 'text'; text: string }] } {
  return jsonResult({
    error: 'filee-cli 未安装',
    hint: '请先通过设置面板下载 Filee 转换引擎（filee/cli/download），或安装官方 Filee 应用',
  });
}

// info 创建 Filee server 实例
export async function createFileeServer(): Promise<McpServer> {
  const server = new McpServer(
    { name: 'filee', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 查询 CLI 安装状态（含下载进度）
  server.registerTool(
    'filee_status',
    {
      description: '查询 Filee 文件转换引擎（filee-cli）安装状态与下载进度',
      inputSchema: {},
    },
    async () => jsonResult(getFileeCliSnapshot()),
  );

  // info 触发 CLI 下载安装
  server.registerTool(
    'filee_install',
    {
      description: '下载并安装 Filee 文件转换引擎（约 150MB，后台下载，支持断点续传与镜像回退）',
      inputSchema: {},
    },
    async () => jsonResult(startFileeDownload()),
  );

  // info 查询支持的格式清单（CLI 已装时动态获取真实矩阵，未装降级静态矩阵）
  server.registerTool(
    'filee_list_formats',
    {
      description:
        '查询 Filee 支持的文件格式清单（源格式扩展名与类别）。CLI 已安装时返回真实格式矩阵，未安装返回内置常用矩阵',
      inputSchema: {
        ext: z.string().optional().describe('按源格式扩展名过滤（如 jpg、docx），缺省返回全部'),
      },
    },
    async ({ ext }) => {
      const cliPath = resolveFileeCliPath();
      const filter = ext?.trim().toLowerCase().replace(/^\./, '');
      // info CLI 已装：formats --json 动态获取（含类别与扩展名别名）
      if (cliPath) {
        const { code, stdout } = await runFileeCli(cliPath, buildFormatsArgs());
        if (code === 0) {
          const formats = parseFormatsJson(stdout, filter);
          if (formats) return jsonResult({ source: 'cli', total: formats.length, formats });
        }
      }
      // info 降级：内置静态矩阵
      const matrix = filter
        ? FILEE_FORMAT_MATRIX.filter((m) => m.ext === filter)
        : FILEE_FORMAT_MATRIX;
      return jsonResult({ source: 'builtin', total: matrix.length, formats: matrix });
    },
  );

  // info 提交转换任务
  server.registerTool(
    'filee_convert',
    {
      description:
        '提交文件格式转换任务（异步执行，返回 taskId，用 filee_convert_status 轮询）。支持图片/PDF/Office文档/电子书/音视频/压缩包等 263+ 格式；转换内核的格式清洗/内容美化开关会自动生效',
      inputSchema: {
        sources: z.array(z.string()).min(1).describe('源文件绝对路径列表'),
        target: z.string().describe('目标格式扩展名（如 pdf、png、mp4）或 Filee 预设名'),
        outputDir: z.string().optional().describe('输出目录（缺省输出到源文件所在目录）'),
        quality: z.number().optional().describe('质量参数 1-100（图片/音视频有效）'),
      },
    },
    async ({ sources, target, outputDir, quality }) => {
      const task = submitFileeConvert({ sources, target, outputDir, quality });
      return jsonResult({ taskId: task.taskId, status: task.status, hint: '用 filee_convert_status 轮询进度' });
    },
  );

  // info 查询任务进度/结果
  server.registerTool(
    'filee_convert_status',
    {
      description: '查询转换任务进度与逐文件结果（taskId 由 filee_convert 返回）',
      inputSchema: {
        taskId: z.string().describe('任务 ID'),
      },
    },
    async ({ taskId }) => {
      const task = getFileeTask(taskId);
      if (!task) return jsonResult({ error: `任务不存在: ${taskId}` });
      return jsonResult(task);
    },
  );

  // info 取消任务
  server.registerTool(
    'filee_convert_cancel',
    {
      description: '取消排队中/运行中的转换任务，或停止 watch 文件夹监听',
      inputSchema: {
        taskId: z.string().describe('任务 ID'),
      },
    },
    async ({ taskId }) => jsonResult({ cancelled: cancelFileeTask(taskId) }),
  );

  // info PDF 合并
  server.registerTool(
    'filee_merge_pdf',
    {
      description: '将多个 PDF 按传入顺序合并为一个 PDF（异步任务）',
      inputSchema: {
        sources: z.array(z.string()).min(2).describe('PDF 文件绝对路径列表（按合并顺序）'),
        outputDir: z.string().optional().describe('输出目录'),
      },
    },
    async ({ sources, outputDir }) => {
      const cliPath = resolveFileeCliPath();
      if (!cliPath) return cliNotReady();
      const { code, stdout, stderr } = await runFileeCli(cliPath, buildPdfMergeArgs(sources, outputDir));
      return jsonResult({ code, stdout: stdout.slice(-2000), stderr: stderr.slice(-2000) });
    },
  );

  // info PDF 拆分（pdf-split 预设，按页拆为多份）
  server.registerTool(
    'filee_split_pdf',
    {
      description: '拆分 PDF（pdf-split 预设，按页拆分为多个 PDF 文件）',
      inputSchema: {
        source: z.string().describe('PDF 文件绝对路径'),
        outputDir: z.string().optional().describe('输出目录'),
      },
    },
    async ({ source, outputDir }) => {
      const cliPath = resolveFileeCliPath();
      if (!cliPath) return cliNotReady();
      const { code, stdout, stderr } = await runFileeCli(cliPath, buildPdfSplitArgs(source, undefined, outputDir));
      return jsonResult({ code, stdout: stdout.slice(-2000), stderr: stderr.slice(-2000) });
    },
  );

  // info PDF 压缩（compress-pdf 预设）
  server.registerTool(
    'filee_compress_pdf',
    {
      description: '压缩 PDF 减小体积（compress-pdf 预设）',
      inputSchema: {
        source: z.string().describe('PDF 文件绝对路径'),
        outputDir: z.string().optional().describe('输出目录'),
      },
    },
    async ({ source, outputDir }) => {
      const cliPath = resolveFileeCliPath();
      if (!cliPath) return cliNotReady();
      const args = buildPdfCompressArgs(source, undefined, outputDir);
      const { code, stdout, stderr } = await runFileeCli(cliPath, args);
      return jsonResult({ code, stdout: stdout.slice(-2000), stderr: stderr.slice(-2000) });
    },
  );

  // info 解压压缩包
  server.registerTool(
    'filee_extract_archive',
    {
      description: '解压压缩包（zip/7z/rar/tar.gz/iso 等）到指定目录',
      inputSchema: {
        source: z.string().describe('压缩包绝对路径'),
        outputDir: z.string().optional().describe('解压目标目录（缺省解压到压缩包旁同名目录）'),
      },
    },
    async ({ source, outputDir }) => {
      const cliPath = resolveFileeCliPath();
      if (!cliPath) return cliNotReady();
      const { code, stdout, stderr } = await runFileeCli(cliPath, buildExtractArchiveArgs(source, outputDir));
      return jsonResult({ code, stdout: stdout.slice(-2000), stderr: stderr.slice(-2000) });
    },
  );

  // info 打包 zip
  server.registerTool(
    'filee_create_archive',
    {
      description: '将多个文件打包为一个 zip 压缩包',
      inputSchema: {
        sources: z.array(z.string()).min(1).describe('待打包文件绝对路径列表'),
        outputDir: z.string().optional().describe('输出目录'),
      },
    },
    async ({ sources, outputDir }) => {
      const cliPath = resolveFileeCliPath();
      if (!cliPath) return cliNotReady();
      const { code, stdout, stderr } = await runFileeCli(cliPath, buildCreateArchiveArgs(sources, outputDir));
      return jsonResult({ code, stdout: stdout.slice(-2000), stderr: stderr.slice(-2000) });
    },
  );

  // info watch 文件夹监听
  server.registerTool(
    'filee_watch_folder',
    {
      description:
        '监听文件夹，新落入的文件自动转换为目标格式（常驻任务，filee_convert_cancel 停止）；转换内核的格式清洗/内容美化开关会自动生效',
      inputSchema: {
        folder: z.string().describe('监听目录绝对路径'),
        target: z.string().describe('目标格式扩展名或预设名'),
        outputDir: z.string().optional().describe('输出目录'),
        moveOriginals: z.boolean().optional().describe('转换后移除原文件'),
      },
    },
    async ({ folder, target, outputDir, moveOriginals }) => {
      const task = submitFileeWatch({ folder, target, outputDir, moveOriginals: moveOriginals === true });
      return jsonResult({ taskId: task.taskId, status: task.status, error: task.error });
    },
  );

  // info 列出最近任务
  server.registerTool(
    'filee_task_list',
    {
      description: '列出最近的转换任务及状态',
      inputSchema: {
        limit: z.number().optional().describe('返回条数（缺省 20，上限 100）'),
      },
    },
    async ({ limit }) => jsonResult({ tasks: listFileeTasks(limit ?? 20) }),
  );

  return server;
}
