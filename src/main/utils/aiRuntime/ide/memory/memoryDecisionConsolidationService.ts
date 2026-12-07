/**
 * 决策记忆三文件巩固服务（IO 层）
 *
 * 按项目决策记忆巩固口径维护 architecture.md / product.md / style.md 三份项目决策文件：
 * 读取当前三文件 + 决策源（decisions.md，按会话归类）+ 项目文档摘要，交给模型做全量重写，
 * 解析 JSON、按行预算与单一归属校验后原子落盘。三文件为增量投影，失败不影响既有记忆主链路。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { aiLogger } from '../../../logger';
import {
  DECISION_CONSOLIDATE_FILES,
  applyDecisionLineBudget,
  buildDecisionConsolidateInputPrompt,
  buildDecisionConsolidateSystemPrompt,
  detectDecisionSingleHomeConflicts,
  parseDecisionConsolidateOutput,
  type DecisionConsolidateFileKey,
  type DecisionConsolidateFiles,
} from './memoryDecisionConsolidateCore';
import { DECISION_DOC_NAME } from './decisionDeltaQueue';

/** 巩固模型生成函数（由调用方注入真实模型，单测注入替身） */
export type DecisionConsolidateGenerator = (input: {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  temperature: number;
}) => Promise<string>;

/** 巩固入参 */
export interface DecisionConsolidationInput {
  /** 记忆目录（三文件与决策源所在） */
  memoryDir: string;
  /** 项目文档摘要（缺省从工作区根 AGENTS.md/README.md 读取；显式提供则优先） */
  projectDocs?: string;
  /** 模型生成函数 */
  generate: DecisionConsolidateGenerator;
  /** 单文件行预算（缺省核心默认 200） */
  maxFileLines?: number;
}

/** 巩固结果 */
export interface DecisionConsolidationResult {
  /** 是否成功落盘 */
  ok: boolean;
  /** 实际写入的文件名 */
  writtenFiles: string[];
  /** 三文件行数 */
  lineCounts: Partial<Record<DecisionConsolidateFileKey, number>>;
  /** 单一归属冲突（告警，不阻断） */
  conflicts: number;
  /** 失败原因（ok=false 时） */
  error?: string;
}

/** 三文件键 → 文件名 */
const FILE_NAME_BY_KEY: Record<DecisionConsolidateFileKey, string> = {
  architecture: 'architecture.md',
  product: 'product.md',
  style: 'style.md',
};

/** 读取文本；文件不存在返回空串 */
async function readTextOrEmpty(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf-8');
  } catch {
    return '';
  }
}

/** 项目文档摘要字符上限 */
const PROJECT_DOCS_DIGEST_MAX_CHARS = 4000;

/**
 * 读取工作区项目文档摘要（AGENTS.md + README.md，去空白并截断）
 * @param root 工作区根
 * @returns 文档摘要文本；均缺失时返回空串
 */
export async function readDecisionProjectDocsDigest(root: string): Promise<string> {
  const parts = await Promise.all([
    readTextOrEmpty(path.join(root, 'AGENTS.md')),
    readTextOrEmpty(path.join(root, 'README.md')),
  ]);
  const joined = parts.map((part) => part.trim()).filter((part) => part.length > 0).join('\n\n');
  if (!joined) {
    return '';
  }
  return joined.length > PROJECT_DOCS_DIGEST_MAX_CHARS
    ? joined.slice(0, PROJECT_DOCS_DIGEST_MAX_CHARS)
    : joined;
}

/** 读取当前三文件内容（缺失按空文件） */
async function readCurrentDecisionFiles(memoryDir: string): Promise<DecisionConsolidateFiles> {
  const [architecture, product, style] = await Promise.all(
    DECISION_CONSOLIDATE_FILES.map((key) => readTextOrEmpty(path.join(memoryDir, FILE_NAME_BY_KEY[key]))),
  );
  return { architecture, product, style };
}

/** 原子写入单文件（临时文件 + rename） */
async function writeFileAtomic(file: string, content: string): Promise<void> {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fs.writeFile(tmp, content, 'utf-8');
  await fs.rename(tmp, file);
}

/**
 * 执行一次三文件决策巩固
 * @param input 巩固入参
 * @returns 巩固结果
 */
export async function runDecisionConsolidation(
  input: DecisionConsolidationInput,
): Promise<DecisionConsolidationResult> {
  try {
    const currentFiles = await readCurrentDecisionFiles(input.memoryDir);
    // info 决策源沿用 decisions.md（增量已由队列合并落盘），缺失时按空源处理
    const sessions = await readTextOrEmpty(path.join(input.memoryDir, DECISION_DOC_NAME));
    // info 项目文档摘要：显式提供优先，否则从工作区根读取 AGENTS.md/README.md
    const projectDocs =
      input.projectDocs ?? (await readDecisionProjectDocsDigest(path.resolve(input.memoryDir, '..', '..')));
    const system = buildDecisionConsolidateSystemPrompt({ maxFileLines: input.maxFileLines });
    const prompt = buildDecisionConsolidateInputPrompt({
      currentFiles,
      projectDocs,
      sessions: sessions.trim() || '（无待处理决策 delta）',
    });
    const output = await input.generate({ system, prompt, maxOutputTokens: 2048, temperature: 0 });
    const parsed = parseDecisionConsolidateOutput(output, { maxFileLines: input.maxFileLines });
    if (!parsed.ok) {
      aiLogger.warn(`[decision-consolidate] 模型输出解析失败: reason=${parsed.reason}`);
      return { ok: false, writtenFiles: [], lineCounts: {}, conflicts: 0, error: parsed.reason };
    }
    // info 单一归属冲突仅告警：模型应保证每决策只落一个文件，冲突不阻断落盘
    const conflicts = detectDecisionSingleHomeConflicts(parsed.plan.files);
    if (conflicts.length > 0) {
      aiLogger.warn(`[decision-consolidate] 检测到 ${conflicts.length} 处单一归属冲突`);
    }
    const writtenFiles: string[] = [];
    const lineCounts: Partial<Record<DecisionConsolidateFileKey, number>> = {};
    for (const key of DECISION_CONSOLIDATE_FILES) {
      const budget = applyDecisionLineBudget(parsed.plan.files[key], input.maxFileLines ?? 200);
      const fileName = FILE_NAME_BY_KEY[key];
      await writeFileAtomic(path.join(input.memoryDir, fileName), budget.text);
      writtenFiles.push(fileName);
      lineCounts[key] = budget.lineCount;
    }
    return { ok: true, writtenFiles, lineCounts, conflicts: conflicts.length };
  } catch (error) {
    return {
      ok: false,
      writtenFiles: [],
      lineCounts: {},
      conflicts: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
