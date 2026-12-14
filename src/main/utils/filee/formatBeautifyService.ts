/**
 * formatBeautifyService — 内容美化 IO 编排。
 *
 * 负责：解析美化模型、抽取源文件正文、调用模型生成大纲、产出守卫，
 * 以及把大纲落成直接产物（pptx/docx/纯文本）或交给 CLI 的临时 Markdown 源。
 * 原始输入文件始终保持不变，临时目录在任务结束时清理。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TextDecoder } from 'node:util';

import { generateText } from 'ai';

import { createLanguageModel } from '../aiRuntime/core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../aiRuntime/core/types';
import { buildPptx } from '../aiRuntime/ide/docs/pptxBuildCore';
import { parseMarkdownBlocks } from './docxMarkdownCore';
import { buildDocxBuffer } from './docxWriteCore';
import { extOfPath, normalizeExt } from './formatCleanCore';
import { getFileeSettings } from './fileeSettings';
import {
  BEAUTIFY_DIRECT_TEXT_TARGET_EXTS,
  BEAUTIFY_MERGE_INPUT_MAX_CHARS,
  BEAUTIFY_TOTAL_MAX_CHARS,
  buildBeautifyMergeSystemPrompt,
  buildBeautifyMergeUserPrompt,
  buildBeautifySystemPrompt,
  buildBeautifyUserPrompt,
  chunkTextForBeautify,
  guardBeautifiedMarkdown,
  outlineToSlides,
  resolveBeautifyApplicability,
  resolveBeautifyOutputTokenBudget,
  type BeautifySourceKind,
} from './formatBeautifyCore';

/** 单次模型调用超时（毫秒） */
const BEAUTIFY_MODEL_TIMEOUT_MS = 120_000;

/** 单次模型输出 token 上限 */
const BEAUTIFY_MAX_OUTPUT_TOKENS = 16_000;

/** 单次模型输出 token 下限（为推理模型预留 reasoning 预算） */
const BEAUTIFY_MIN_OUTPUT_TOKENS = 2_048;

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

/** 美化文本调用结论 */
export interface BeautifyTextResult {
  /** 美化后的大纲（未应用时为格式化前的原文） */
  outline: string;
  /** 是否真正采用美化结果 */
  applied: boolean;
  /** 未应用原因 */
  error?: string;
  /** 产出与原文长度比 */
  ratio?: number;
}

/**
 * 解析内容美化模型：开关关闭或无可用模型时返回 null。
 * 显式配置 formatBeautify 优先，未配置时回退 formatClean，最后回退全局默认模型。
 */
export async function resolveFormatBeautifyModelConfig(
  sessionKey: string,
): Promise<AIAssistantRuntimeConfig | null> {
  if (!getFileeSettings().beautifyEnabled) {
    return null;
  }
  const { resolveIdeAuxiliaryModelSelection } = await import('../aiRuntime/ide/chat/ideChatService');
  const beautify = resolveIdeAuxiliaryModelSelection('formatBeautify', sessionKey);
  if (beautify?.explicit) {
    return beautify.config;
  }
  const clean = resolveIdeAuxiliaryModelSelection('formatClean', sessionKey);
  if (clean?.explicit) {
    return clean.config;
  }
  return beautify?.config ?? null;
}

/** 读取 UTF-8 文本（超大/二进制/非 UTF-8/失败返回 null） */
async function readTextFile(filePath: string): Promise<string | null> {
  try {
    const info = await fs.stat(filePath);
    if (info.size > TEXT_READ_MAX_BYTES) {
      return null;
    }
    const buffer = await fs.readFile(filePath);
    if (buffer.includes(0)) {
      return null;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

/** 源正文抽取结论 */
interface ExtractedSourceText {
  /** 抽取出的正文 */
  text: string;
}

/** 按源格式类别抽取正文（失败返回 error 字段） */
async function extractSourceText(input: {
  sourcePath: string;
  kind: BeautifySourceKind;
  signal?: AbortSignal;
}): Promise<ExtractedSourceText | { error: string }> {
  if (input.kind === 'text') {
    const text = await readTextFile(input.sourcePath);
    if (text === null) {
      return { error: 'read-failed' };
    }
    return { text };
  }
  if (input.kind === 'docx' || input.kind === 'pptx') {
    try {
      const { extractOfficeDocument } = await import('../aiRuntime/ide/docs/officeDocService');
      const result = await extractOfficeDocument({
        filePath: input.sourcePath,
        ...(input.signal ? { signal: input.signal } : {}),
      });
      if (!result.ok) {
        return { error: result.errorKind };
      }
      return { text: result.value.markdown };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
  try {
    const { extractPdfText } = await import(
      '../aiRuntime/ide/chat/tools/readMedia/pdfTextService'
    );
    const result = await extractPdfText({ filePath: input.sourcePath });
    if (!result.ok) {
      return { error: result.errorKind };
    }
    return { text: result.value.text };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** 单段大纲提炼调用 */
async function beautifyChunk(input: {
  chunk: string;
  partIndex: number;
  partTotal: number;
  ext: string;
  targetExt: string;
  modelConfig: AIAssistantRuntimeConfig;
  signal?: AbortSignal;
}): Promise<string> {
  const result = await generateText({
    model: createLanguageModel(input.modelConfig),
    system: buildBeautifySystemPrompt(input.targetExt),
    prompt: buildBeautifyUserPrompt({
      text: input.chunk,
      ext: input.ext,
      targetExt: input.targetExt,
      partIndex: input.partIndex,
      partTotal: input.partTotal,
    }),
    maxOutputTokens: Math.min(
      BEAUTIFY_MAX_OUTPUT_TOKENS,
      Math.max(BEAUTIFY_MIN_OUTPUT_TOKENS, resolveBeautifyOutputTokenBudget(input.chunk.length)),
    ),
    temperature: 0.3,
    // info 关闭 Anthropic thinking：避免网关返回缺少 signature 的 thinking 块导致解析失败
    ...(input.modelConfig.apiProtocol === 'anthropic-messages'
      ? { providerOptions: { anthropic: { thinking: { type: 'disabled' as const } } } }
      : {}),
    abortSignal: input.signal ?? createTimeoutSignal(BEAUTIFY_MODEL_TIMEOUT_MS),
  });
  return result.text;
}

/** 多段大纲合并调用 */
async function mergeOutlineFragments(input: {
  fragments: string[];
  targetExt: string;
  modelConfig: AIAssistantRuntimeConfig;
  signal?: AbortSignal;
}): Promise<string> {
  const mergedInputLength = input.fragments.reduce((total, item) => total + item.length, 0);
  const result = await generateText({
    model: createLanguageModel(input.modelConfig),
    system: buildBeautifyMergeSystemPrompt(),
    prompt: buildBeautifyMergeUserPrompt({ fragments: input.fragments, targetExt: input.targetExt }),
    maxOutputTokens: Math.min(
      BEAUTIFY_MAX_OUTPUT_TOKENS,
      Math.max(BEAUTIFY_MIN_OUTPUT_TOKENS, resolveBeautifyOutputTokenBudget(mergedInputLength)),
    ),
    temperature: 0.2,
    ...(input.modelConfig.apiProtocol === 'anthropic-messages'
      ? { providerOptions: { anthropic: { thinking: { type: 'disabled' as const } } } }
      : {}),
    abortSignal: input.signal ?? createTimeoutSignal(BEAUTIFY_MODEL_TIMEOUT_MS),
  });
  return result.text;
}

/**
 * 把整篇正文提炼为结构化大纲：
 * 长文先分段提炼，超过合并上限时再做一次整合；最后做产出结构守卫。
 * 任一步失败都返回 applied=false，由调用方回退普通转换。
 */
export async function beautifyText(input: {
  text: string;
  ext: string;
  targetExt: string;
  modelConfig: AIAssistantRuntimeConfig;
  signal?: AbortSignal;
}): Promise<BeautifyTextResult> {
  const source = input.text ?? '';
  if (!source.trim()) {
    return { outline: source, applied: false, error: 'empty' };
  }
  if (source.length > BEAUTIFY_TOTAL_MAX_CHARS) {
    return { outline: source, applied: false, error: 'too-large' };
  }
  try {
    const chunks = chunkTextForBeautify(source);
    const fragments: string[] = [];
    for (let index = 0; index < chunks.length; index += 1) {
      if (input.signal?.aborted) {
        throw new Error('aborted');
      }
      fragments.push(
        await beautifyChunk({
          chunk: chunks[index],
          partIndex: index,
          partTotal: chunks.length,
          ext: input.ext,
          targetExt: input.targetExt,
          modelConfig: input.modelConfig,
          ...(input.signal ? { signal: input.signal } : {}),
        }),
      );
    }
    let outline = fragments.join('\n\n').trim();
    if (fragments.length > 1 && outline.length > BEAUTIFY_MERGE_INPUT_MAX_CHARS) {
      outline = (
        await mergeOutlineFragments({
          fragments,
          targetExt: input.targetExt,
          modelConfig: input.modelConfig,
          ...(input.signal ? { signal: input.signal } : {}),
        })
      ).trim();
    }
    const guard = guardBeautifiedMarkdown({ original: source, beautified: outline });
    if (!guard.ok) {
      return { outline: source, applied: false, error: guard.reason, ratio: guard.ratio };
    }
    return { outline, applied: true, ratio: guard.ratio };
  } catch (error) {
    return {
      outline: source,
      applied: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 单文件美化准备结论 */
export interface BeautifyPrepareResult {
  /** 是否采用美化结果 */
  applied: boolean;
  /** 未应用原因（回退普通转换时记录） */
  error?: string;
  /** 已生成的直接产物临时路径（pptx/docx/md/txt） */
  directOutput?: string;
  /** 交给 CLI 继续转换的临时 Markdown 源路径 */
  cliSource?: string;
  /** pptx 目标的演示页数 */
  slides?: number;
}

/** 写入临时文件（自动创建目录） */
async function writeTempFile(filePath: string, content: string | Buffer): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

/**
 * 单文件内容美化准备：
 * 抽取正文 → 模型提炼大纲 → 按目标格式落成直接产物或 CLI 临时源。
 * 不适用、抽取失败、模型失败或直接产物生成失败时 applied=false。
 */
export async function prepareBeautifiedSource(input: {
  sourcePath: string;
  target: string;
  modelConfig: AIAssistantRuntimeConfig;
  tempDir: string;
  slot: number;
  signal?: AbortSignal;
}): Promise<BeautifyPrepareResult> {
  const applicability = resolveBeautifyApplicability({
    sourcePath: input.sourcePath,
    target: input.target,
  });
  if (!applicability.applicable || !applicability.sourceKind) {
    return { applied: false };
  }
  const extracted = await extractSourceText({
    sourcePath: input.sourcePath,
    kind: applicability.sourceKind,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if ('error' in extracted) {
    return { applied: false, error: `extract-${extracted.error}` };
  }
  const beautified = await beautifyText({
    text: extracted.text,
    ext: extOfPath(input.sourcePath),
    targetExt: applicability.targetExt,
    modelConfig: input.modelConfig,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (!beautified.applied) {
    return { applied: false, ...(beautified.error ? { error: beautified.error } : {}) };
  }

  const targetExt = applicability.targetExt;
  const baseName = path.basename(input.sourcePath, path.extname(input.sourcePath));
  try {
    if (targetExt === 'pptx' || targetExt === 'ppt') {
      const { title, slides } = outlineToSlides(beautified.outline, baseName);
      const buffer = buildPptx(
        slides.map((slide) => ({ title: slide.title, bullets: slide.bullets })),
        { title, author: 'yuna' },
      );
      const output = path.join(input.tempDir, `beautify-${input.slot}.pptx`);
      await writeTempFile(output, buffer);
      return { applied: true, directOutput: output, slides: slides.length };
    }
    if (targetExt === 'docx') {
      const buffer = await buildDocxBuffer(parseMarkdownBlocks(beautified.outline));
      const output = path.join(input.tempDir, `beautify-${input.slot}.docx`);
      await writeTempFile(output, buffer);
      return { applied: true, directOutput: output };
    }
    if (BEAUTIFY_DIRECT_TEXT_TARGET_EXTS.has(targetExt)) {
      const output = path.join(input.tempDir, `beautify-${input.slot}.${targetExt}`);
      await writeTempFile(output, beautified.outline);
      return { applied: true, directOutput: output };
    }
    // info 其余目标：写 Markdown 临时源，交给 CLI 继续转换
    const cliSource = path.join(input.tempDir, `beautify-src-${input.slot}.md`);
    await writeTempFile(cliSource, beautified.outline);
    return { applied: true, cliSource };
  } catch (error) {
    return {
      applied: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 创建任务级美化临时目录 */
export async function createBeautifyTempDir(taskId: string): Promise<string> {
  const dir = path.join(os.tmpdir(), 'yuna-filee-beautify', taskId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** 删除任务级美化临时目录（成功失败都调用） */
export async function removeBeautifyTempDir(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // info 临时目录删除失败不影响任务终态
  }
}

/** 目标扩展名归一（供任务管理器命名产物） */
export function resolveBeautifyOutputExt(target: string): string {
  return normalizeExt(target);
}
