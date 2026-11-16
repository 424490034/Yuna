// info 内嵌浏览器下载与 PDF 导出动作（主进程直接读取 session / webContents）

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  buildPdfExportResult,
  buildPdfPrintOptions,
  resolvePdfOutputPath,
} from './browserPdfExport';
import {
  installBrowserDownloadTracker,
  resolveBrowserDownloadDir,
} from './browserDownloadTracker';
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

/** 确保下载跟踪已安装（每次动作顺带刷新缺省落盘目录） */
function ensureTracker(
  target: BrowserSurfaceTarget,
  workspaceRoot: string | null,
) {
  return installBrowserDownloadTracker(target.webContents.session, {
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
