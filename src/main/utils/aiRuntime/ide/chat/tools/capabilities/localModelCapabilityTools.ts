/**
 * localModelCapabilityTools — 本地 OCR / 语义检索工具执行器与定义
 *
 * 口径：OCR 图片走本地 PaddleOCR；PDF 先提取文本，扫描件限页渲染后 OCR。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tool as aiTool } from 'ai';
import type { Tool } from 'ai';
import { DEFAULT_WORKSPACE_SKIP_DIRS } from '../../workspaceContextCore';
import { createWorkspaceFileIndexService } from '../../workspaceFileIndexService';
import { declareToolTiers } from '../../ideToolLoadModeCore';
import {
  ocrInputSchema,
  semanticSearchInputSchema,
} from './agentCapabilityToolSchemas';
import { searchWorkspaceSemantics } from './workspaceSemanticSearch';

/** 受支持图片扩展名 */
const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
]);

/** PDF 文本低于该字符数视为扫描型 */
const PDF_TEXT_MIN_CHARS = 20;
/** 单次 PDF 最多处理页数 */
const PDF_MAX_PAGES = 10;

/** OCR 模型路径 */
export interface OcrModelPathsLike {
  detection: string;
  recognition: string;
  charactersDictionary: string;
}

/** OCR 工具依赖 */
export interface OcrToolDeps {
  /** 解析工作区相对路径 */
  resolvePath: (value: string) => string;
  /** 读取扩展名 */
  extname: (value: string) => string;
  /** 读取文件状态 */
  statFile: (value: string) => Promise<{ isFile: boolean } | null>;
  /** 获取模型路径 */
  modelPaths: () => OcrModelPathsLike;
  /** 执行图片 OCR */
  recognize: (
    paths: OcrModelPathsLike,
    filePath: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  /** 提取 PDF 内嵌文本 */
  processPdf: (filePath: string) => Promise<{ text: string }>;
  /** 探测 PDF 页数 */
  probePdf: (
    filePath: string,
  ) => Promise<{ ok: true; pages: number } | { ok: false; kind: string }>;
  /** 渲染 PDF 单页 */
  renderPdfPage: (input: {
    filePath: string;
    page: number;
    maxBytes: number;
    signal?: AbortSignal;
  }) => Promise<
    | { ok: true; png: Buffer }
    | { ok: false; kind: string; message: string }
  >;
  /** 单页 PNG 体积上限 */
  maxPdfPageBytes: number;
}

/** 把渲染 PNG 写入临时文件供 OCR 服务读取 */
async function writeTempPng(png: Buffer): Promise<string> {
  const filePath = path.join(
    os.tmpdir(),
    `ocr-page-${Date.now()}-${Math.random().toString(16).slice(2)}.png`,
  );
  await fs.promises.writeFile(filePath, png);
  return filePath;
}

/** 执行 ocr 工具 */
export async function runOcrTool(
  input: { path: string },
  deps: OcrToolDeps,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const filePath = deps.resolvePath(input.path);
    const stat = await deps.statFile(filePath);
    if (!stat?.isFile) {
      return `error: 文件不存在或不可读：${input.path}`;
    }
    const ext = deps.extname(filePath).toLowerCase();
    if (IMAGE_EXTENSIONS.has(ext)) {
      const text = await deps.recognize(deps.modelPaths(), filePath, signal);
      return text.trim() || '(no text recognized)';
    }
    if (ext !== '.pdf') {
      return `error: 不支持的文件类型：${ext || '(none)'}`;
    }
    const extracted = await deps.processPdf(filePath);
    if (extracted.text.trim().length >= PDF_TEXT_MIN_CHARS) {
      return extracted.text;
    }
    const probe = await deps.probePdf(filePath);
    if (!probe.ok) {
      return `error: PDF 无法读取（${probe.kind}）`;
    }
    const pageCount = Math.min(probe.pages, PDF_MAX_PAGES);
    const pages: string[] = [];
    for (let page = 1; page <= pageCount; page += 1) {
      signal?.throwIfAborted();
      const rendered = await deps.renderPdfPage({
        filePath,
        page,
        maxBytes: deps.maxPdfPageBytes,
        ...(signal ? { signal } : {}),
      });
      if (!rendered.ok) {
        if (rendered.kind === 'renderer-missing') {
          return 'error: 扫描型 PDF 需要 PDF 页面渲染能力（pdftocairo），当前渲染器不可用。';
        }
        pages.push(`(page ${page} failed: ${rendered.message})`);
        continue;
      }
      const tempPath = await writeTempPng(rendered.png);
      try {
        const text = await deps.recognize(deps.modelPaths(), tempPath, signal);
        pages.push(`--- page ${page} ---\n${text}`);
      } finally {
        await fs.promises.unlink(tempPath).catch(() => undefined);
      }
    }
    const truncated =
      probe.pages > PDF_MAX_PAGES
        ? `\n\n（已截断：仅处理前 ${PDF_MAX_PAGES} / ${probe.pages} 页）`
        : '';
    return pages.join('\n\n') + truncated;
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** 创建 OCR 工具定义 */
export function createOcrCapabilityToolEntry(
  deps: OcrToolDeps,
  description: string,
): Tool {
  return declareToolTiers(
    aiTool({
      description,
      inputSchema: ocrInputSchema,
      execute: async (
        input: { path: string },
        options?: { abortSignal?: AbortSignal },
      ) => runOcrTool(input, deps, options?.abortSignal),
    }),
    { loadMode: 'discoverable', approvalTier: () => 'read' },
  );
}

/** 语义检索工具依赖 */
export interface SemanticSearchToolDeps {
  /** 工作区根 */
  workspaceRoot: string | undefined;
  /** 语义检索编排实现 */
  search: typeof searchWorkspaceSemantics;
}

/** 执行 semantic_search 工具 */
export async function runSemanticSearchTool(
  input: { query: string; limit?: number },
  deps: SemanticSearchToolDeps,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const result = await deps.search(
      {
        workspaceRoot: deps.workspaceRoot,
        query: input.query,
        limit: input.limit ?? 8,
      },
      {
        listFiles: async (root) =>
          createWorkspaceFileIndexService().list(root, {
            includeDotDirs: false,
            ignoreDirs: [...DEFAULT_WORKSPACE_SKIP_DIRS],
            maxFiles: 800,
            followLinks: 'never',
            detail: 'minimal',
            order: 'path',
          }),
        readFile: async (relPath) => {
          const abs = path.resolve(deps.workspaceRoot ?? '', relPath);
          return fs.promises.readFile(abs, 'utf8');
        },
        embed: async (texts) => {
          const { embedTexts } = await import(
            '../../../../inference/localEmbeddingProvider'
          );
          return embedTexts(texts, signal);
        },
        signal,
      },
    );
    return JSON.stringify(result);
  } catch (error) {
    if (signal?.aborted) {
      return 'error: 语义检索已取消。';
    }
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** 创建语义检索工具定义 */
export function createSemanticSearchCapabilityToolEntry(
  deps: SemanticSearchToolDeps,
  description: string,
): Tool {
  return declareToolTiers(
    aiTool({
      description,
      inputSchema: semanticSearchInputSchema,
      execute: async (
        input: { query: string; limit?: number },
        options?: { abortSignal?: AbortSignal },
      ) => runSemanticSearchTool(input, deps, options?.abortSignal),
    }),
    { loadMode: 'discoverable', approvalTier: () => 'read' },
  );
}
