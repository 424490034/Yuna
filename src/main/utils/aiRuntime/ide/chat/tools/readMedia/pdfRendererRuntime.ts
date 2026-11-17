/**
 * pdfRendererRuntime — PDF 页图渲染器解析与命令执行。
 *
 * 解析顺序：环境变量 → 系统 PATH → 随包 poppler；
 * 命令执行带超时、取消信号与有界输出缓冲。
 */

import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** 渲染器运行时视图 */
export interface PdfRendererRuntimeView {
  /** pdftocairo 绝对路径（不可用为 null） */
  rendererPath: string | null;
  /** 是否可用 */
  available: boolean;
}

/** 渲染命令结果 */
export interface PdfRenderCommandResult {
  /** 退出码 */
  code: number;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 是否因超时被终止 */
  timedOut?: boolean;
}

/** 命令超时（毫秒） */
export const PDF_COMMAND_TIMEOUT_MS = 60_000;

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
export function execPdfCommand(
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
        // execFile 超时会以 killed/signal 标记而非字符串错误码
        const timedOut = Boolean(error && (error.killed || error.signal));
        const code =
          error && typeof error.code === 'number'
            ? error.code
            : error
              ? 1
              : 0;
        resolve({
          code,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          ...(timedOut ? { timedOut: true } : {}),
        });
      },
    );
  });
}
