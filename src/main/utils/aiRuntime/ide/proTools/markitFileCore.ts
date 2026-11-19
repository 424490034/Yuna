/**
 * markitFileCore — Markit 文件渲染管线
 *
 * 读取工作区内 Markdown 文件，经安全渲染核心转换后原子写入工作区 HTML；
 * 输入输出均受字节上限与工作区路径约束，失败返回结构化错误。
 */

import fs from 'node:fs';

import { writeFileAtomicallySync } from '../../core/atomicFile';
import {
  MARKIT_RENDER_DEFAULT_MAX_INPUT_BYTES,
  MARKIT_RENDER_DEFAULT_MAX_OUTPUT_BYTES,
  renderMarkitToHtml,
  type MarkitRawHtmlMode,
} from './markitRenderCore';
import { ProToolWorkspacePathError, resolveProToolWorkspacePath } from './proToolWorkspacePathCore';

/** 文件管线错误码 */
export type MarkitFileCode =
  | 'ok'
  | 'invalid_path'
  | 'path_escape'
  | 'input_missing'
  | 'input_too_large'
  | 'output_too_large'
  | 'render_failed'
  | 'read_failed'
  | 'write_failed';

/** 文件管线选项 */
export interface MarkitFileOptions {
  /** 工作区目录 */
  workspaceDir: string;
  /** Markdown 输入文件（工作区相对路径或工作区内绝对路径） */
  inputPath: string;
  /** HTML 输出文件（工作区相对路径或工作区内绝对路径） */
  outputPath: string;
  /** 输入字节上限 */
  maxInputBytes?: number;
  /** 输出字节上限 */
  maxOutputBytes?: number;
  /** 原始 HTML 处理方式 */
  rawHtmlMode?: MarkitRawHtmlMode;
}

/** 文件管线结果 */
export interface MarkitFileResult {
  /** 是否成功写出 */
  ok: boolean;
  /** 结果代码 */
  code: MarkitFileCode;
  /** 输入文件绝对路径 */
  inputPath: string | null;
  /** 输出文件绝对路径 */
  outputPath: string | null;
  /** 输入字节数 */
  inputBytes: number;
  /** 输出字节数 */
  outputBytes: number;
  /** 输出是否本应被截断 */
  truncated: boolean;
  /** 失败原因 */
  error: string | null;
}

/** 归一化字节上限 */
function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

/** 构造失败结果 */
function createFailure(
  code: MarkitFileCode,
  error: string,
  paths: { inputPath: string | null; outputPath: string | null },
): MarkitFileResult {
  return {
    ok: false,
    code,
    inputPath: paths.inputPath,
    outputPath: paths.outputPath,
    inputBytes: 0,
    outputBytes: 0,
    truncated: false,
    error,
  };
}

/** 将路径错误映射为管线错误码 */
function mapPathFailure(error: ProToolWorkspacePathError): MarkitFileCode {
  return error.code === 'path-escape' ? 'path_escape' : 'invalid_path';
}

/** 判断两个绝对路径是否指向同一位置 */
function isSamePath(left: string, right: string): boolean {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** 渲染 Markdown 文件并原子写出 HTML */
export function renderMarkitFile(options: MarkitFileOptions): MarkitFileResult {
  /** 已解析的输入绝对路径 */
  let inputPath: string | null = null;
  /** 已解析的输出绝对路径 */
  let outputPath: string | null = null;
  try {
    inputPath = resolveProToolWorkspacePath({
      workspaceDir: options.workspaceDir,
      filePath: options.inputPath,
      label: 'Markdown 输入文件',
    }).filePath;
    outputPath = resolveProToolWorkspacePath({
      workspaceDir: options.workspaceDir,
      filePath: options.outputPath,
      label: 'HTML 输出文件',
    }).filePath;
  } catch (error) {
    if (error instanceof ProToolWorkspacePathError) {
      return createFailure(mapPathFailure(error), error.message, { inputPath, outputPath });
    }
    return createFailure('invalid_path', error instanceof Error ? error.message : String(error), {
      inputPath,
      outputPath,
    });
  }
  if (isSamePath(inputPath, outputPath)) {
    return createFailure('invalid_path', '输入与输出路径不能相同', { inputPath, outputPath });
  }
  if (!fs.existsSync(inputPath)) {
    return createFailure('input_missing', `Markdown 输入文件不存在: ${inputPath}`, { inputPath, outputPath });
  }
  /** 生效输入字节上限 */
  const maxInputBytes = normalizeLimit(options.maxInputBytes, MARKIT_RENDER_DEFAULT_MAX_INPUT_BYTES);
  /** 生效输出字节上限 */
  const maxOutputBytes = normalizeLimit(options.maxOutputBytes, MARKIT_RENDER_DEFAULT_MAX_OUTPUT_BYTES);
  try {
    // info 先按文件大小拒绝超大输入，避免整文件读入
    /** 输入文件状态 */
    const stat = fs.statSync(inputPath);
    if (!stat.isFile()) {
      return createFailure('invalid_path', `Markdown 输入不是普通文件: ${inputPath}`, {
        inputPath,
        outputPath,
      });
    }
    if (stat.size > maxInputBytes) {
      return createFailure('input_too_large', `Markdown 输入超过上限（${stat.size} > ${maxInputBytes} 字节）`, {
        inputPath,
        outputPath,
      });
    }
    /** 去掉 BOM 的 Markdown 文本 */
    const markdown = fs.readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, '');
    /** 渲染结果 */
    const rendered = renderMarkitToHtml(markdown, {
      maxInputBytes,
      maxOutputBytes,
      rawHtmlMode: options.rawHtmlMode,
    });
    if (!rendered.ok) {
      /** 渲染失败映射后的错误码 */
      const code: MarkitFileCode = rendered.code === 'input_too_large' ? 'input_too_large' : 'render_failed';
      return createFailure(code, rendered.error ?? 'Markdown 渲染失败', { inputPath, outputPath });
    }
    if (rendered.truncated) {
      return {
        ...createFailure('output_too_large', `HTML 输出超过上限（${maxOutputBytes} 字节），未写出文件`, {
          inputPath,
          outputPath,
        }),
        inputBytes: rendered.inputBytes,
        truncated: true,
      };
    }
    try {
      writeFileAtomicallySync(outputPath, rendered.html);
    } catch (error) {
      return createFailure('write_failed', error instanceof Error ? error.message : String(error), {
        inputPath,
        outputPath,
      });
    }
    return {
      ok: true,
      code: 'ok',
      inputPath,
      outputPath,
      inputBytes: rendered.inputBytes,
      outputBytes: rendered.outputBytes,
      truncated: false,
      error: null,
    };
  } catch (error) {
    /** 异常文本 */
    const message = error instanceof Error ? error.message : String(error);
    /** 读取阶段错误码 */
    const code: MarkitFileCode = error instanceof ProToolWorkspacePathError ? mapPathFailure(error) : 'read_failed';
    return createFailure(code, message, { inputPath, outputPath });
  }
}
