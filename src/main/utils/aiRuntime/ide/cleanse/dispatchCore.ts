/**
 * dispatchCore — 修复批次分发
 * 批次经并发受限的队列派发给注入的执行器；失败回收为账目不中断他批；进度成对上报
 */
import { collectLanguages, inferLanguageFromPath } from './balanceCore';
import type {
  CleanseBatchOutcome,
  CleanseDiagnostic,
  CleanseDispatchOptions,
  CleanseDispatchResult,
  CleanseRepairBatch,
  CleanseRepairExecutor,
} from './types';

/** 分发并发缺省上限（与负载划分缺省保持一致） */
const DEFAULT_DISPATCH_CONCURRENCY = 3;

/** 语言感知修复提示表（按语言生成对应生态的修复约束片段） */
const LANGUAGE_REPAIR_HINTS: Readonly<Record<string, string>> = {
  typescript: '- TypeScript：优先用 tsc/eslint 复核类型与 lint 约束，禁止用 any 压制诊断',
  javascript: '- JavaScript：保持既有模块风格，修复后用 eslint 复核',
  rust: '- Rust：遵循所有权与借用规则，修复后用 cargo clippy 复核',
  python: '- Python：遵循 PEP 8，修复后用 ruff 复核',
  go: '- Go：遵循 gofmt 与显式错误处理，修复后用 golangci-lint 复核',
  java: '- Java：遵循既有构建配置，修复后用项目构建复核',
  kotlin: '- Kotlin：遵循 Gradle 构建配置，修复后用 gradle check 复核',
  csharp: '- C#：遵循 .NET 工程约定，修复后用 dotnet build 复核',
  cpp: '- C/C++：修复后用 clang-tidy 复核，保持编译数据库配置不变',
  css: '- CSS：遵循既有样式约定，避免引入新的硬编码颜色',
  json: '- JSON：只修复结构性错误，保持既有格式化风格',
  yaml: '- YAML：注意缩进层级，修复后保持键序稳定',
};

/** 语言缺省提示（未知语言回退通用约束） */
const FALLBACK_REPAIR_HINT = '- 通用：最小化改动，只修复诊断指明的问题，不做无关重构';

/** 诊断定位文本（文件:行:列，项目级诊断显示为 <project>） */
function formatLocation(diagnostic: CleanseDiagnostic): string {
  if (!diagnostic.file) {
    return '<project>';
  }
  const line = diagnostic.line !== undefined ? `:${diagnostic.line}` : '';
  const column = diagnostic.column !== undefined && diagnostic.line !== undefined ? `:${diagnostic.column}` : '';
  return `${diagnostic.file}${line}${column}`;
}

/** 诊断集合涉及语言去重列表（复用负载划分的语言推断） */
export { collectLanguages, inferLanguageFromPath };

/** 单条诊断的修复上下文文本（定位 + 级别 + 规则 + 消息 + 建议） */
export function formatDiagnosticContext(diagnostic: CleanseDiagnostic): string {
  const rule = diagnostic.rule ? ` [${diagnostic.rule}]` : '';
  const suggestion = diagnostic.suggestion ? `（建议：${diagnostic.suggestion}）` : '';
  return `- [${diagnostic.severity}] ${formatLocation(diagnostic)} ${diagnostic.checker}${rule}: ${diagnostic.message}${suggestion}`;
}

/** 按批内诊断语言生成语言感知修复提示片段（未知语言回退通用约束） */
export function buildRepairPrompt(diagnostics: readonly CleanseDiagnostic[]): string {
  const lines: string[] = ['# 修复任务', '', '## 待修复诊断', ...diagnostics.map(formatDiagnosticContext), '', '## 修复约束'];
  const languages = collectLanguages(diagnostics);
  const hints = languages.length > 0 ? languages.map((language) => LANGUAGE_REPAIR_HINTS[language] ?? FALLBACK_REPAIR_HINT) : [FALLBACK_REPAIR_HINT];
  lines.push(...hints);
  lines.push('- 只修改诊断指明的行及其必要局部上下文，禁止无关重构');
  lines.push('- 同文件多处问题一次性修复，修完自检不引入新诊断');
  lines.push('- 禁止执行任何提交动作（git add / git commit / git push / 创建分支），修复结果交由上层验证');
  return lines.join('\n');
}

/** 单批携带的修复上下文（提示片段 + 批次元信息） */
export interface CleanseBatchContext {
  /** 批次序号 */
  batchIndex: number;
  /** 语言感知修复提示（供执行器渲染进子代理任务书） */
  prompt: string;
  /** 批内诊断 */
  diagnostics: readonly CleanseDiagnostic[];
  /** 批内涉及语言 */
  languages: string[];
}

/** 构造单批修复上下文（执行器真实接线时的任务书素材） */
export function buildBatchContext(batch: CleanseRepairBatch): CleanseBatchContext {
  return {
    batchIndex: batch.index,
    prompt: buildRepairPrompt(batch.diagnostics),
    diagnostics: batch.diagnostics,
    languages: collectLanguages(batch.diagnostics),
  };
}

/** 并发受限的批次队列执行：单批异常回收为失败账目，不中断他批；中止后不再派发新批次 */
export async function dispatchBatches(
  batches: readonly CleanseRepairBatch[],
  executor: CleanseRepairExecutor,
  options: CleanseDispatchOptions = {},
): Promise<CleanseDispatchResult> {
  const maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? DEFAULT_DISPATCH_CONCURRENCY));
  const round = Math.max(1, Math.floor(options.round ?? 1));
  const outcomes: CleanseBatchOutcome[] = [];
  const failedBatches: number[] = [];
  let aborted = false;
  let active = 0;
  let nextIndex = 0;

  /** 派发单个批次：进度成对上报 + 异常回收为失败结算 */
  const runOne = async (batch: CleanseRepairBatch): Promise<void> => {
    const activeBefore = active;
    active += 1;
    options.onProgress?.({ type: 'batch-start', round, batchIndex: batch.index, totalBatches: batches.length, activeBefore, activeAfter: active });
    let outcome: CleanseBatchOutcome;
    try {
      outcome = await executor.run(batch);
    } catch (error) {
      // 执行器抛错按失败结算，不让单批异常打断整体分发
      outcome = { batchIndex: batch.index, success: false, output: '', error: error instanceof Error ? error.message : String(error) };
    }
    active -= 1;
    if (!outcome.success) {
      failedBatches.push(batch.index);
    }
    outcomes.push(outcome);
    options.onProgress?.({
      type: 'batch-finish',
      round,
      batchIndex: batch.index,
      totalBatches: batches.length,
      activeBefore: active + 1,
      activeAfter: active,
      success: outcome.success,
    });
  };

  /** 填满并发槽位；队列耗尽且无在跑批次时结算 */
  const pump = (finish: () => void): void => {
    if (options.signal?.aborted) {
      aborted = true;
    }
    while (!aborted && active < maxConcurrency && nextIndex < batches.length) {
      const batch = batches[nextIndex];
      nextIndex += 1;
      void runOne(batch).then(
        () => {
          pump(finish);
        },
        () => {
          pump(finish);
        },
      );
    }
    if (active === 0) {
      finish();
    }
  };

  await new Promise<void>((resolve) => {
    pump(resolve);
  });

  outcomes.sort((left, right) => left.batchIndex - right.batchIndex);
  failedBatches.sort((left, right) => left - right);
  return { outcomes, failedBatches, aborted };
}
