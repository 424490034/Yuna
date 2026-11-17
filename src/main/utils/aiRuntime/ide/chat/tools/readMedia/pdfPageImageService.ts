/**
 * pdfPageImageService — PDF 单页图像渲染服务层（AG4）。
 *
 * 职责：解析可用的 pdftocairo（设置路径 → 系统 PATH → 随包二进制），
 * 渲染单页 PNG 并做体积边界；渲染工具缺失时返回可操作降级提示。
 */

import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  buildPdftocairoArgs,
  isValidPdfPage,
  PDF_PAGE_MAX_EDGE,
} from './pdfPageCore';

/** 默认输出体积上限（字节） */
export const PDF_PAGE_MAX_BYTES = 5 * 1024 * 1024;

/** 渲染命令结果 */
export interface PdfRenderCommandResult {
  /** 退出码 */
  code: number;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
}

/** 渲染器运行时视图 */
export interface PdfRendererRuntimeView {
  /** pdftocairo 绝对路径（不可用为 null） */
  rendererPath: string | null;
  /** 是否可用 */
  available: boolean;
}

/** 渲染服务依赖（测试可注入外部工具边界） */
export interface PdfPageRenderDeps {
  /** 解析渲染器 */
  resolveRenderer: () => PdfRendererRuntimeView;
  /** 执行渲染命令 */
  runCommand: (
    binary: string,
    args: string[],
    signal?: AbortSignal,
  ) => Promise<PdfRenderCommandResult>;
  /** 创建临时目录 */
  makeTempDir: () => Promise<string>;
  /** 删除临时目录 */
  removeTempDir: (dir: string) => Promise<void>;
  /** 读取输出文件 */
  readFile: (file: string) => Promise<Buffer>;
}

/** 渲染入参 */
export interface PdfPageRenderInput {
  /** PDF 绝对路径 */
  filePath: string;
  /** 页号（1 起） */
  page: number;
  /** 输出 PNG 体积上限（字节） */
  maxBytes: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 渲染结果 */
export type PdfPageRenderResult =
  | { ok: true; png: Buffer }
  | {
      ok: false;
      kind: 'renderer-missing' | 'out-of-range' | 'render-failed' | 'too-large';
      message: string;
    };

/** 命令超时（毫秒） */
const PDF_COMMAND_TIMEOUT_MS = 60_000;

/** 判定路径是否为存在的文件 */
function isExistingFile(candidate: string | undefined | null): candidate is string {
  if (!candidate) {
    return false;
  }
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/** 平台可执行文件名 */
function rendererNames(): string[] {
  return process.platform === 'win32' ? ['pdftocairo.exe', 'pdftocairo'] : ['pdftocairo'];
}

/** 从环境变量读取渲染器路径 */
function fromEnv(): string | null {
  for (const key of ['YUNA_PDFTOCAIRO_PATH', 'PDFTOCAIRO_PATH']) {
    const value = process.env[key];
    if (isExistingFile(value)) {
      return value;
    }
  }
  return null;
}

/** 从系统 PATH 查找渲染器 */
function fromSystemPath(): string | null {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of rendererNames()) {
      const candidate = path.join(dir, name);
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

/** 随包 poppler 目录（按平台） */
function bundledPopplerSegments(): string[] | null {
  if (process.platform === 'win32') {
    return ['pdf-poppler', 'lib', 'win', 'poppler-0.51', 'bin'];
  }
  if (process.platform === 'darwin') {
    return ['pdf-poppler', 'lib', 'osx', 'poppler-0.66', 'bin'];
  }
  return null;
}

/** 从随包 poppler 查找渲染器（开发态与 asar 解包目录） */
function fromBundled(): string | null {
  const segments = bundledPopplerSegments();
  if (!segments) {
    return null;
  }
  const roots = [
    process.cwd(),
    process.resourcesPath
      ? path.join(process.resourcesPath, 'app.asar.unpacked')
      : '',
  ].filter(Boolean);
  for (const root of roots) {
    for (const name of rendererNames()) {
      const candidate = path.join(root, 'node_modules', ...segments, name);
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

/** 解析 PDF 渲染器（环境变量 → 系统 PATH → 随包二进制） */
export function resolvePdfRendererRuntime(): PdfRendererRuntimeView {
  const rendererPath = fromEnv() ?? fromSystemPath() ?? fromBundled();
  return { rendererPath, available: rendererPath !== null };
}

/** 执行渲染命令（带超时与取消信号） */
function execCommand(
  binary: string,
  args: string[],
  signal?: AbortSignal,
): Promise<PdfRenderCommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      binary,
      args,
      {
        maxBuffer: 2 * 1024 * 1024,
        timeout: PDF_COMMAND_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error && typeof error.code === 'string') {
          reject(error);
          return;
        }
        const code =
          error && typeof error.code === 'number'
            ? error.code
            : error
              ? 1
              : 0;
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

/** 缺省依赖 */
const DEFAULT_DEPS: PdfPageRenderDeps = {
  resolveRenderer: resolvePdfRendererRuntime,
  runCommand: execCommand,
  makeTempDir: () => fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-pdf-page-')),
  removeTempDir: (dir) => fsp.rm(dir, { recursive: true, force: true }),
  readFile: (file) => fsp.readFile(file),
};

/** 归一化体积上限 */
function normalizeMaxBytes(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : PDF_PAGE_MAX_BYTES;
}

/** 构造渲染器缺失提示 */
function missingRendererMessage(): string {
  return (
    '未检测到 PDF 页面渲染工具（pdftocairo）。' +
    '请安装 poppler-utils 并确保其位于 PATH 中，或把目标页另存为 PNG 后读取。'
  );
}

/**
 * 渲染 PDF 单页为有界 PNG。
 * @param input 渲染入参
 * @param overrides 依赖覆盖（测试注入）
 */
export async function renderPdfPageImage(
  input: PdfPageRenderInput,
  overrides?: Partial<PdfPageRenderDeps>,
): Promise<PdfPageRenderResult> {
  if (!isValidPdfPage(input.page)) {
    return {
      ok: false,
      kind: 'out-of-range',
      message: `PDF 页号超出可用范围：${input.page}（仅支持 1~2000 的单页读取）。`,
    };
  }
  const deps: PdfPageRenderDeps = { ...DEFAULT_DEPS, ...overrides };
  const runtime = deps.resolveRenderer();
  if (!runtime.available || !runtime.rendererPath) {
    return { ok: false, kind: 'renderer-missing', message: missingRendererMessage() };
  }
  const maxBytes = normalizeMaxBytes(input.maxBytes);
  const tempDir = await deps.makeTempDir();
  const outputPrefix = path.join(tempDir, 'page');
  try {
    const result = await deps.runCommand(
      runtime.rendererPath,
      buildPdftocairoArgs({ inputPath: input.filePath, outputPrefix, page: input.page }),
      input.signal,
    );
    if (result.code !== 0) {
      const detail = result.stderr.trim().slice(-300) || `exit ${result.code}`;
      return {
        ok: false,
        kind: 'render-failed',
        message:
          `PDF 第 ${input.page} 页渲染失败（pdftocairo 退出码 ${result.code}）：${detail}。` +
          '请确认 PDF 未加密且页号存在，或把目标页另存为 PNG 后读取。',
      };
    }
    const png = await deps.readFile(`${outputPrefix}.png`).catch(() => null);
    if (!png || png.length === 0) {
      return {
        ok: false,
        kind: 'render-failed',
        message: `PDF 第 ${input.page} 页渲染失败：未生成图片。请把目标页另存为 PNG 后读取。`,
      };
    }
    if (png.length > maxBytes) {
      return {
        ok: false,
        kind: 'too-large',
        message:
          `PDF 第 ${input.page} 页渲染结果过大（${png.length} 字节 > ${maxBytes} 字节，长边上限 ${PDF_PAGE_MAX_EDGE}px）。` +
          '请先裁剪 PDF 页面或另存为更小的图片后读取。',
      };
    }
    return { ok: true, png };
  } finally {
    await deps.removeTempDir(tempDir).catch(() => undefined);
  }
}
