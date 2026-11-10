/**
 * formatCleanService — 格式清洗 IO 编排。
 *
 * 负责：解析清洗模型、调用模型清洗文本、写临时源文件/临时输出并原子替换；
 * 原始输入文件始终保持不变，临时目录在任务结束时清理。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TextDecoder } from 'node:util';

import { generateText } from 'ai';

import { createLanguageModel } from '../aiRuntime/core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../aiRuntime/core/types';
import { parseMarkdownBlocks } from './docxMarkdownCore';
import { buildDocxBuffer } from './docxWriteCore';
import { getFileeSettings } from './fileeSettings';
import {
  buildFormatCleanSystemPrompt,
  buildFormatCleanUserPrompt,
  chunkTextForClean,
  CLEAN_HTML_MAX_CHARS,
  CLEAN_TOTAL_MAX_CHARS,
  extOfPath,
  guardCleanedText,
  normalizeExt,
  resolveFormatCleanStage,
  type FormatCleanMode,
} from './formatCleanCore';

/** 单次模型调用超时（毫秒） */
const CLEAN_MODEL_TIMEOUT_MS = 90_000;

/** 单次模型输出 token 上限 */
const CLEAN_MAX_OUTPUT_TOKENS = 8_000;

/** 单次模型输出 token 下限（为推理模型预留 reasoning 预算，避免正文被截空） */
const CLEAN_MIN_OUTPUT_TOKENS = 2_048;

/** 按文本长度计算输出 token 预算（短文本也保留推理空间） */
export function resolveCleanOutputTokenBudget(textLength: number): number {
  return Math.min(
    CLEAN_MAX_OUTPUT_TOKENS,
    Math.max(CLEAN_MIN_OUTPUT_TOKENS, Math.ceil(textLength * 1.2)),
  );
}

/** 文本读取上限（字节，防超大文件进内存） */
const TEXT_READ_MAX_BYTES = 2 * 1024 * 1024;

/** 创建超时取消信号（兼容无 AbortSignal.timeout 的运行环境） */
function createTimeoutSignal(timeoutMs: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  (timer as unknown as { unref?: () => void }).unref?.();
  return controller.signal;
}

/** 清洗文本结论 */
export interface CleanTextResult {
  /** 清洗后文本（未应用时为原文） */
  text: string;
  /** 是否真正采用清洗结果 */
  applied: boolean;
  /** 未应用原因 */
  error?: string;
}

/** 解析格式清洗模型：总开关关闭或无可用模型时返回 null（显式配置优先，未配置回退默认模型） */
export async function resolveFormatCleanModelConfig(
  sessionKey: string,
): Promise<AIAssistantRuntimeConfig | null> {
  if (!getFileeSettings().cleanEnabled) {
    return null;
  }
  const { resolveIdeAuxiliaryModelSelection } = await import('../aiRuntime/ide/chat/ideChatService');
  // info 显式配置优先；未配置时回退会话/全局默认模型，任务级会话键保证身份头稳定
  return resolveIdeAuxiliaryModelSelection('formatClean', sessionKey)?.config ?? null;
}

/** 读取 UTF-8 文本（超大/二进制/非 UTF-8/失败返回 null） */
async function readTextFile(filePath: string): Promise<string | null> {
  try {
    const stat = await fs.stat(filePath);
    if (stat.size > TEXT_READ_MAX_BYTES) {
      return null;
    }
    const buffer = await fs.readFile(filePath);
    if (buffer.includes(0)) {
      return null;
    }
    // info 严格 UTF-8 解码：非 UTF-8（如 GBK）直接跳过清洗，避免临时副本乱码
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

/** 提取 docx HTML（用于检测图片/表格等富内容） */
async function extractDocxHtml(filePath: string): Promise<string | null> {
  try {
    const { convertToHtml } = await import('mammoth');
    const result = await convertToHtml({ path: filePath });
    return result.value ?? '';
  } catch {
    return null;
  }
}

/** 提取 docx 纯文本（失败返回 null） */
async function extractDocxText(filePath: string): Promise<string | null> {
  try {
    const { extractRawText } = await import('mammoth');
    const result = await extractRawText({ path: filePath });
    return result.value ?? '';
  } catch {
    return null;
  }
}

/** 用同目录临时文件原子替换目标文件（跨盘/占用失败时保留原目标） */
async function replaceFile(tempPath: string, targetPath: string): Promise<void> {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const staging = path.join(dir, `.yuna-clean-${process.pid}-${Date.now()}-${path.basename(targetPath)}`);
  try {
    await fs.copyFile(tempPath, staging);
    await fs.rename(staging, targetPath);
  } finally {
    await fs.rm(staging, { force: true }).catch(() => undefined);
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

/** 调用模型清洗单段文本 */
async function cleanChunk(input: {
  chunk: string;
  mode: FormatCleanMode;
  ext: string;
  modelConfig: AIAssistantRuntimeConfig;
  signal?: AbortSignal;
}): Promise<string> {
  const result = await generateText({
    model: createLanguageModel(input.modelConfig),
    system: buildFormatCleanSystemPrompt(input.mode),
    prompt: buildFormatCleanUserPrompt({ mode: input.mode, ext: input.ext, text: input.chunk }),
    maxOutputTokens: resolveCleanOutputTokenBudget(input.chunk.length),
    temperature: 0,
    // info 清洗任务关闭 Anthropic thinking：避免网关返回缺少 signature 的 thinking 块导致解析失败
    ...(input.modelConfig.apiProtocol === 'anthropic-messages'
      ? { providerOptions: { anthropic: { thinking: { type: 'disabled' as const } } } }
      : {}),
    abortSignal: input.signal ?? createTimeoutSignal(CLEAN_MODEL_TIMEOUT_MS),
  });
  return result.text;
}

/**
 * 清洗整篇文本：分块调用模型 → 拼接 → 内容保真守卫。
 * 失败或守卫拒绝时返回原文（applied=false）。
 */
export async function cleanText(input: {
  text: string;
  mode: FormatCleanMode;
  ext: string;
  modelConfig: AIAssistantRuntimeConfig;
  signal?: AbortSignal;
}): Promise<CleanTextResult> {
  const source = input.text ?? '';
  if (!source.trim()) {
    return { text: source, applied: false, error: 'empty' };
  }
  if (source.length > CLEAN_TOTAL_MAX_CHARS) {
    return { text: source, applied: false, error: 'too-large' };
  }
  const ext = normalizeExt(input.ext);
  if ((ext === 'html' || ext === 'htm') && source.length > CLEAN_HTML_MAX_CHARS) {
    return { text: source, applied: false, error: 'too-large-html' };
  }
  try {
    const chunks = chunkTextForClean(source, input.mode);
    const cleanedChunks: string[] = [];
    for (const chunk of chunks) {
      cleanedChunks.push(
        await cleanChunk({
          chunk,
          mode: input.mode,
          ext: input.ext,
          modelConfig: input.modelConfig,
          ...(input.signal ? { signal: input.signal } : {}),
        }),
      );
    }
    const cleaned = cleanedChunks.join(input.mode === 'markdown' ? '\n\n' : '');
    const guard = guardCleanedText({ original: source, cleaned, mode: input.mode, ext: input.ext });
    if (!guard.ok) {
      return { text: source, applied: false, error: guard.reason };
    }
    if (cleaned.trim() === source.trim()) {
      return { text: source, applied: false };
    }
    return { text: cleaned, applied: true };
  } catch (error) {
    return {
      text: source,
      applied: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 前置清洗：清洗后的文本写入临时副本，原文件不变。
 * 不适用或清洗失败时返回原路径。
 */
export async function preCleanSource(input: {
  sourcePath: string;
  target: string;
  modelConfig: AIAssistantRuntimeConfig;
  tempDir: string;
  slot: number;
  signal?: AbortSignal;
}): Promise<{ path: string; applied: boolean; error?: string }> {
  const decision = resolveFormatCleanStage({ sourcePath: input.sourcePath, target: input.target });
  if (decision.stage !== 'pre') {
    return { path: input.sourcePath, applied: false };
  }
  const text = await readTextFile(input.sourcePath);
  if (text === null) {
    return { path: input.sourcePath, applied: false, error: 'read-failed' };
  }
  const result = await cleanText({
    text,
    mode: decision.mode,
    ext: extOfPath(input.sourcePath),
    modelConfig: input.modelConfig,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (!result.applied) {
    return { path: input.sourcePath, applied: false, ...(result.error ? { error: result.error } : {}) };
  }
  const tempPath = path.join(input.tempDir, `src-${input.slot}`, path.basename(input.sourcePath));
  await fs.mkdir(path.dirname(tempPath), { recursive: true });
  await fs.writeFile(tempPath, result.text, 'utf8');
  return { path: tempPath, applied: true };
}

/**
 * 后置清洗：清洗转换输出并用临时文件替换；失败时保留原输出。
 * 文本目标保持目标格式；docx 目标按 Markdown 重建。
 */
export async function postCleanOutput(input: {
  outputPath: string;
  sourcePath: string;
  target: string;
  modelConfig: AIAssistantRuntimeConfig;
  tempDir: string;
  slot: number;
  signal?: AbortSignal;
}): Promise<{ applied: boolean; error?: string }> {
  const decision = resolveFormatCleanStage({ sourcePath: input.sourcePath, target: input.target });
  if (decision.stage !== 'post') {
    return { applied: false };
  }
  if (decision.mode === 'markdown') {
    const html = await extractDocxHtml(input.outputPath);
    if (html === null) {
      return { applied: false, error: 'read-failed' };
    }
    // info 含图片/表格时不重建 docx，避免静默丢失富内容（保留 CLI 原输出）
    if (/<img\b/i.test(html) || /<table\b/i.test(html)) {
      return { applied: false, error: 'rich-content-skipped' };
    }
    const text = await extractDocxText(input.outputPath);
    if (text === null) {
      return { applied: false, error: 'read-failed' };
    }
    const result = await cleanText({
      text,
      mode: 'markdown',
      ext: 'docx',
      modelConfig: input.modelConfig,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (!result.applied) {
      return { applied: false, ...(result.error ? { error: result.error } : {}) };
    }
    const buffer = await buildDocxBuffer(parseMarkdownBlocks(result.text));
    const tempPath = path.join(input.tempDir, `out-${input.slot}.docx`);
    await fs.mkdir(path.dirname(tempPath), { recursive: true });
    await fs.writeFile(tempPath, buffer);
    await replaceFile(tempPath, input.outputPath);
    return { applied: true };
  }
  const targetExt = extOfPath(input.outputPath);
  const text = await readTextFile(input.outputPath);
  if (text === null) {
    return { applied: false, error: 'read-failed' };
  }
  const result = await cleanText({
    text,
    mode: 'same-format',
    ext: targetExt,
    modelConfig: input.modelConfig,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (!result.applied) {
    return { applied: false, ...(result.error ? { error: result.error } : {}) };
  }
  const tempPath = path.join(input.tempDir, `out-${input.slot}.${targetExt || 'txt'}`);
  await fs.mkdir(path.dirname(tempPath), { recursive: true });
  await fs.writeFile(tempPath, result.text, 'utf8');
  await replaceFile(tempPath, input.outputPath);
  return { applied: true };
}

/** 创建任务级临时目录 */
export async function createCleanTempDir(taskId: string): Promise<string> {
  const dir = path.join(os.tmpdir(), 'yuna-filee-clean', taskId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** 删除任务级临时目录（成功失败都调用） */
export async function removeCleanTempDir(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // info 临时目录删除失败不影响任务终态
  }
}
