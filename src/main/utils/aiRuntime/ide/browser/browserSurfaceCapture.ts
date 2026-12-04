// info 内嵌浏览器下载与 PDF 导出动作（主进程直接读取 session / webContents）

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import sharp, { type Metadata } from 'sharp';
import {
  BROWSER_SCREENSHOT_MAX_EDGE,
  buildBrowserPointerFrame,
  describeBrowserScreenshotCoordinates,
  type BrowserPointerFrame,
} from './browserPointerSpace';
import {
  buildPdfExportResult,
  buildPdfPrintOptions,
  resolvePdfOutputPath,
} from './browserPdfExport';
import { resolveBrowserDownloadDir } from './browserDownloadTracker';
import { installYunaBrowserDownloadTracking } from './browserDownloadBridge';
import {
  BrowserReadTimeoutError,
  remainingBrowserReadMs,
  runWithBrowserReadBudget,
  withBrowserReadTimeout,
} from './browserReadBudget';
import { getBrowserTargetQuarantineReason } from './browserQuickRead';
import { resolveBrowserCommandTimeout } from './browserCommandPending';
import type {
  BrowserSurfaceActionInput,
  BrowserSurfaceActionResult,
  BrowserSurfaceTarget,
} from './browserSurfaceTypes';

/** 截图输出格式 */
export type BrowserScreenshotFormat = 'png' | 'jpeg';

/** 截图默认字节上限：超过后回落缩略图，避免 IPC/模型读取超大图 */
export const BROWSER_SCREENSHOT_MAX_BYTES = 1_500_000;

/** 缩略图长边上限（字节超限时进一步收敛） */
export const BROWSER_SCREENSHOT_THUMBNAIL_MAX_EDGE = 1_024;

/** 缩略图 JPEG 质量 */
export const BROWSER_SCREENSHOT_THUMBNAIL_QUALITY = 72;

/** 缩略图最小长边（到此后不再继续缩小） */
const BROWSER_SCREENSHOT_MIN_EDGE = 64;

/** 截图覆盖区域（决定图像坐标对应的 CSS 空间） */
export type BrowserScreenshotArea = 'viewport' | 'page' | 'element';

/** 浏览器截图缩放入参 */
export interface BrowserScreenshotPrepareInput {
  /** 浏览器原始编码字节 */
  bytes: Buffer;
  /** 截图覆盖区域 */
  area: BrowserScreenshotArea;
  /** 长边上限（缺省 2000px） */
  maxEdge?: number;
  /** 字节上限（缺省 1500000，超过后回落缩略图） */
  maxBytes?: number;
}

/** 浏览器截图缩放结果 */
export interface BrowserScreenshotPrepareResult {
  /** 落盘/回传用的图像字节（未超限时为原始字节） */
  buffer: Buffer;
  /** 模型可见宽 */
  width: number;
  /** 模型可见高 */
  height: number;
  /** 原始 CSS 宽（无法解码时为 null） */
  originalWidth: number | null;
  /** 原始 CSS 高（无法解码时为 null） */
  originalHeight: number | null;
  /** 视口截图帧（无帧表示图像像素即视口 CSS 像素） */
  frame: BrowserPointerFrame | undefined;
  /** 图像无法解码（保留原始字节） */
  decodeFailed: boolean;
  /** 坐标注记（图像即 CSS 像素时缺省） */
  note: string | undefined;
  /** 实际输出格式（缩略图回落时可能为 jpeg） */
  format: BrowserScreenshotFormat;
  /** 是否已回落为缩略图 */
  thumbnail: boolean;
  /** 是否因字节上限触发了重新编码 */
  byteCapApplied: boolean;
}

/** 按目标尺寸与格式编码截图 */
async function encodeBrowserScreenshot(input: {
  /** 原始编码字节 */
  bytes: Buffer;
  /** 输出宽 */
  width: number;
  /** 输出高 */
  height: number;
  /** 输出格式 */
  format: BrowserScreenshotFormat;
}): Promise<Buffer> {
  const pipeline = sharp(input.bytes).resize({
    width: input.width,
    height: input.height,
    fit: 'inside',
    withoutEnlargement: true,
  });
  return input.format === 'jpeg'
    ? await pipeline.jpeg({ quality: BROWSER_SCREENSHOT_THUMBNAIL_QUALITY }).toBuffer()
    : await pipeline.png().toBuffer();
}

/** 按长边目标等比换算输出尺寸 */
function scaleToLongEdge(input: {
  /** 原始宽 */
  originalWidth: number;
  /** 原始高 */
  originalHeight: number;
  /** 目标长边 */
  longEdge: number;
}): { width: number; height: number } {
  const sourceEdge = Math.max(input.originalWidth, input.originalHeight);
  const ratio = Math.min(1, input.longEdge / sourceEdge);
  return {
    width: Math.max(1, Math.round(input.originalWidth * ratio)),
    height: Math.max(1, Math.round(input.originalHeight * ratio)),
  };
}

/**
 * 按模型可见尺寸缩放浏览器截图：CSS 像素优先、长边与字节均不超过上限，
 * 字节超限时等比回落为 JPEG 缩略图并给出坐标映射注记，避免模型把缩放图上的位置当成页面坐标
 * @param input 原始字节、区域、长边与字节上限
 */
export async function prepareBrowserScreenshot(
  input: BrowserScreenshotPrepareInput,
): Promise<BrowserScreenshotPrepareResult> {
  const cap = Math.max(1, Math.floor(input.maxEdge ?? BROWSER_SCREENSHOT_MAX_EDGE));
  const byteCap = Math.max(1, Math.floor(input.maxBytes ?? BROWSER_SCREENSHOT_MAX_BYTES));
  let meta: Metadata;
  try {
    meta = await sharp(input.bytes).metadata();
  } catch {
    // info 无法解码时保留原图：不假装已经按 CSS 像素缩放
    return {
      buffer: input.bytes,
      width: 0,
      height: 0,
      originalWidth: null,
      originalHeight: null,
      frame: undefined,
      decodeFailed: true,
      note: describeBrowserScreenshotCoordinates({
        area: input.area,
        decodeFailed: true,
        originalWidth: null,
        originalHeight: null,
        width: 0,
        height: 0,
        frame: undefined,
      }),
      format: 'png',
      thumbnail: false,
      byteCapApplied: false,
    };
  }
  const originalWidth = meta.width ?? null;
  const originalHeight = meta.height ?? null;
  if (!originalWidth || !originalHeight) {
    return {
      buffer: input.bytes,
      width: 0,
      height: 0,
      originalWidth: null,
      originalHeight: null,
      frame: undefined,
      decodeFailed: true,
      note: describeBrowserScreenshotCoordinates({
        area: input.area,
        decodeFailed: true,
        originalWidth: null,
        originalHeight: null,
        width: 0,
        height: 0,
        frame: undefined,
      }),
      format: 'png',
      thumbnail: false,
      byteCapApplied: false,
    };
  }
  const longEdge = Math.max(originalWidth, originalHeight);
  const sourceFormat: BrowserScreenshotFormat = meta.format === 'jpeg' ? 'jpeg' : 'png';
  const sourceIsEncoded = meta.format === 'png' || meta.format === 'jpeg';
  const withinEdge = longEdge <= cap;
  const withinBytes = input.bytes.length <= byteCap;
  let width = originalWidth;
  let height = originalHeight;
  let format: BrowserScreenshotFormat = sourceFormat;
  let buffer: Buffer;
  if (withinEdge && withinBytes && sourceIsEncoded) {
    // info 未超限时直接复用原始字节，避免无谓的重新编码
    buffer = input.bytes;
  } else {
    if (!withinEdge) {
      const scaled = scaleToLongEdge({ originalWidth, originalHeight, longEdge: cap });
      width = scaled.width;
      height = scaled.height;
      // info 超长边统一输出 PNG（无损），避免 JPEG 重新编码把细线位置糊掉
      format = 'png';
    }
    buffer = await encodeBrowserScreenshot({
      bytes: input.bytes,
      width,
      height,
      format,
    });
  }
  let thumbnail = false;
  let byteCapApplied = false;
  if (buffer.length > byteCap) {
    // info 字节超限：只回传缩略图，先切 JPEG 再逐步缩小长边直到落入上限
    byteCapApplied = true;
    thumbnail = true;
    format = 'jpeg';
    let targetEdge = Math.min(
      Math.max(width, height),
      BROWSER_SCREENSHOT_THUMBNAIL_MAX_EDGE,
      longEdge,
    );
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const scaled = scaleToLongEdge({
        originalWidth,
        originalHeight,
        longEdge: targetEdge,
      });
      width = scaled.width;
      height = scaled.height;
      buffer = await encodeBrowserScreenshot({
        bytes: input.bytes,
        width,
        height,
        format: 'jpeg',
      });
      if (buffer.length <= byteCap || targetEdge <= BROWSER_SCREENSHOT_MIN_EDGE) {
        break;
      }
      targetEdge = Math.max(
        BROWSER_SCREENSHOT_MIN_EDGE,
        Math.floor(targetEdge * 0.75),
      );
    }
  }
  const frame = buildBrowserPointerFrame({
    area: input.area,
    originalWidth,
    originalHeight,
    width,
    height,
  });
  const note = describeBrowserScreenshotCoordinates({
    area: input.area,
    decodeFailed: false,
    originalWidth,
    originalHeight,
    width,
    height,
    frame,
  });
  return {
    buffer,
    width,
    height,
    originalWidth,
    originalHeight,
    frame,
    decodeFailed: false,
    note,
    format,
    thumbnail,
    byteCapApplied,
  };
}

/** 确保下载跟踪已安装（每次动作顺带刷新缺省落盘目录） */
function ensureTracker(
  target: BrowserSurfaceTarget,
  workspaceRoot: string | null,
) {
  return installYunaBrowserDownloadTracking(target.webContents.session, {
    downloadDir: resolveBrowserDownloadDir(workspaceRoot),
  });
}

/** 列出下载记录 */
export function handleDownloadList(
  target: BrowserSurfaceTarget,
  _input: BrowserSurfaceActionInput,
  workspaceRoot: string | null,
): BrowserSurfaceActionResult {
  const tracker = ensureTracker(target, workspaceRoot);
  const records = tracker.list();
  return { ok: true, result: { total: records.length, records } };
}

/** 按 id（缺省最近一次）等待下载完成 */
export async function handleDownloadWait(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
  workspaceRoot: string | null,
): Promise<BrowserSurfaceActionResult> {
  const tracker = ensureTracker(target, workspaceRoot);
  const outcome = await tracker.wait(
    input.downloadId,
    input.timeoutMs ?? 30_000,
  );
  if (outcome.record) {
    return { ok: true, result: outcome.record };
  }
  if (outcome.timedOut) {
    return {
      ok: false,
      error: `download-timeout: no download completed within ${input.timeoutMs ?? 30_000}ms`,
    };
  }
  return {
    ok: false,
    error: `download-not-found: ${input.downloadId ?? '(latest)'}`,
  };
}

/** 取消指定下载 */
export function handleDownloadCancel(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
  workspaceRoot: string | null,
): BrowserSurfaceActionResult {
  if (!input.downloadId) {
    return { ok: false, error: 'downloadId is required for downloadCancel' };
  }
  const tracker = ensureTracker(target, workspaceRoot);
  const cancelled = tracker.cancel(input.downloadId);
  return cancelled
    ? { ok: true, result: { downloadId: input.downloadId, cancelled: true } }
    : {
        ok: false,
        error: `download-not-found: ${input.downloadId}. It may already have finished.`,
      };
}

/** 导出当前页面为 PDF */
export async function handlePdfExport(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
  workspaceRoot: string | null,
): Promise<BrowserSurfaceActionResult> {
  const printOptions = buildPdfPrintOptions({
    paperFormat: input.paperFormat,
    landscape: input.landscape,
    printBackground: input.printBackground,
  });
  const quarantined = getBrowserTargetQuarantineReason(target.webContents);
  if (quarantined) {
    return { ok: false, error: quarantined };
  }
  // info PDF 导出同样受共享读取预算约束，卡死页面快速失败并给出恢复指引
  let buffer: Buffer;
  try {
    buffer = await runWithBrowserReadBudget(
      input.timeoutMs ?? resolveBrowserCommandTimeout(),
      async () =>
        await withBrowserReadTimeout(
          target.webContents.printToPDF(printOptions),
          remainingBrowserReadMs(),
          'browser pdf export',
        ),
    );
  } catch (error) {
    if (error instanceof BrowserReadTimeoutError) {
      return {
        ok: false,
        error:
          'unresponsive: browser pdf export did not answer within its read budget. ' +
          'Call reload or navigate (goto) to reload the page, or close the tab and open it again.',
      };
    }
    throw error;
  }
  const output = resolvePdfOutputPath({
    workspaceRoot,
    filePath: input.filePath,
  });
  await fs.mkdir(path.dirname(output.path), { recursive: true });
  await fs.writeFile(output.path, buffer);
  return {
    ok: true,
    result: {
      ...buildPdfExportResult({
        path: output.path,
        relPath: output.relPath,
        sizeBytes: buffer.byteLength,
        url: target.webContents.getURL(),
      }),
      paperFormat: printOptions.pageSize,
      landscape: printOptions.landscape,
      printBackground: printOptions.printBackground,
    },
  };
}
