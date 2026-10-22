/**
 * 提交前预检（阻断式门禁）
 *
 * 口径：
 * - 预检由若干「检查项」组成，每项声明是否必需（required）与同步/异步执行；
 * - 必需项失败 → 整体阻断；非必需项失败 → 仅告警；
 * - 结果逐项可读，便于渲染层展示与日志留痕。
 */
import { findCredentials } from './credentialPatternsCore';

/** 检查项结果 */
export interface PreflightCheckResult {
  /** 是否通过 */
  ok: boolean;
  /** 说明 */
  message?: string;
}

/** 检查项 */
export interface PreflightCheck {
  /** 检查名 */
  name: string;
  /** 是否必需（失败即阻断） */
  required?: boolean;
  /** 执行 */
  run: () => Promise<PreflightCheckResult> | PreflightCheckResult;
}

/** 预检报告 */
export interface PreflightReport {
  /** 是否放行 */
  ok: boolean;
  /** 阻断项 */
  blocked: string[];
  /** 告警项 */
  warnings: string[];
  /** 逐项结果 */
  results: Array<{ name: string; ok: boolean; message?: string }>;
}

/**
 * 执行预检
 *
 * @param checks 检查项
 * @returns 预检报告
 */
export async function runPreflight(checks: readonly PreflightCheck[]): Promise<PreflightReport> {
  const blocked: string[] = [];
  const warnings: string[] = [];
  const results: Array<{ name: string; ok: boolean; message?: string }> = [];

  for (const check of checks) {
    let outcome: PreflightCheckResult;
    try {
      outcome = await check.run();
    } catch (error) {
      outcome = { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
    results.push({ name: check.name, ok: outcome.ok, ...(outcome.message ? { message: outcome.message } : {}) });
    if (outcome.ok) {
      continue;
    }
    if (check.required === false) {
      warnings.push(`${check.name}：${outcome.message ?? '未通过'}`);
    } else {
      blocked.push(`${check.name}：${outcome.message ?? '未通过'}`);
    }
  }

  return { ok: blocked.length === 0, blocked, warnings, results };
}

/**
 * 创建「暂存内容凭据扫描」检查
 *
 * @param input 待提交文件（路径 + 内容）
 * @returns 检查项
 */
export function createSecretScanCheck(input: {
  files: readonly { path: string; content: string }[];
}): PreflightCheck {
  return {
    name: 'secret-scan',
    required: true,
    run: () => {
      const offenders: string[] = [];
      for (const file of input.files) {
        const hits = findCredentials(file.content);
        if (hits.length > 0) {
          const names = [...new Set(hits.map((hit) => hit.name))];
          offenders.push(`${file.path}（${names.join(', ')}）`);
        }
      }
      return offenders.length === 0
        ? { ok: true }
        : { ok: false, message: `发现疑似凭据：${offenders.join('；')}` };
    },
  };
}

/**
 * 创建「禁止路径」检查
 *
 * @param input 文件清单与禁止模式（glob，仅支持 `*`）
 * @returns 检查项
 */
export function createForbiddenPathCheck(input: {
  files: readonly string[];
  patterns: readonly string[];
}): PreflightCheck {
  /** 简易 glob 匹配 */
  const matches = (pattern: string, value: string): boolean => {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(value);
  };
  return {
    name: 'forbidden-path',
    required: true,
    run: () => {
      const offenders = input.files.filter((file) =>
        input.patterns.some((pattern) => matches(pattern, file.replace(/\\/g, '/'))),
      );
      return offenders.length === 0
        ? { ok: true }
        : { ok: false, message: `命中禁止路径：${offenders.join(', ')}` };
    },
  };
}

/**
 * 创建「提交信息规范」检查
 *
 * @param message 提交信息
 * @returns 检查项
 */
export function createCommitMessageCheck(message: string): PreflightCheck {
  const pattern = /^(feat|fix|docs|style|refactor|test|chore)(\([^)]+\))?: .+/;
  return {
    name: 'commit-message',
    required: false,
    run: () =>
      pattern.test(message.trim())
        ? { ok: true }
        : { ok: false, message: '提交信息需符合 type(scope): description 格式' },
  };
}
