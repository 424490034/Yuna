// 13 步升级冒烟：命令行参数、步骤执行与证据采集
import fs from 'node:fs';
import path from 'node:path';
import { STEPS } from '../steps/index.mjs';
import { captureScreenshot, consoleTail } from './cdp.mjs';
import { OUT_DIR } from './runtime.mjs';
import { StepSkip } from './types.mjs';
import { safeSlug, toMessage } from './util.mjs';

/** 命令行参数 */
export function parseArgs(argv) {
  // 参数对象
  const options = { keep: false, list: false, help: false };
  for (const arg of argv) {
    if (arg === '--keep') {
      options.keep = true;
    } else if (arg === '--list') {
      options.list = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    }
  }
  return options;
}

/** 打印帮助 */
export function printHelp() {
  console.log('用法: node scripts/smoke-13/run.mjs [--keep] [--list]');
  console.log('  --keep  保留隔离夹具工作区，便于失败排查');
  console.log('  --list  仅打印 13 步清单后退出');
  console.log('退出码: 0=全部通过或跳过；1=存在失败或清理失败');
}

/** 打印步骤清单 */
export function printSteps() {
  for (const step of STEPS) {
    console.log(`${String(step.id).padStart(2, '0')} ${step.name}`);
  }
}

/** 步骤序号补零 */
export function stepPad(id) {
  return String(id).padStart(2, '0');
}

/** 采集失败/跳过现场（截图 + 控制台尾部） */
export async function captureArtifacts(ctx, step) {
  // 证据路径
  const artifacts = [];
  if (!ctx?.runtime?.cdp) {
    return artifacts;
  }
  // 截图
  const shot = await captureScreenshot(
    ctx.runtime.cdp,
    OUT_DIR,
    `step-${stepPad(step.id)}-${safeSlug(step.name)}`,
  );
  if (shot) {
    artifacts.push(shot);
  }
  // 控制台尾部
  const tail = consoleTail(ctx.runtime.cdp);
  if (tail) {
    // 控制台证据文件
    const file = path.join(OUT_DIR, `step-${stepPad(step.id)}-console.log`);
    fs.writeFileSync(file, tail, 'utf8');
    artifacts.push(file);
  }
  return artifacts;
}

/** 执行单个步骤并统一封装结果 */
export async function executeStep(step, ctx) {
  // 开始时间
  const startedAt = Date.now();
  try {
    // 步骤返回值
    const outcome = await step.run(ctx);
    return {
      id: step.id,
      name: step.name,
      status: 'pass',
      summary: outcome?.summary ?? '通过',
      details: Array.isArray(outcome?.details) ? outcome.details : [],
      artifacts: [],
      manualSteps: [],
      error: '',
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    // 现场证据
    const artifacts = await captureArtifacts(ctx, step);
    if (error instanceof StepSkip) {
      return {
        id: step.id,
        name: step.name,
        status: 'skip',
        summary: error.message,
        details: [],
        artifacts,
        manualSteps: error.manualSteps,
        error: '',
        durationMs: Date.now() - startedAt,
      };
    }
    // 错误摘要
    const message = toMessage(error);
    return {
      id: step.id,
      name: step.name,
      status: 'fail',
      summary: message,
      details: [],
      artifacts,
      manualSteps: [],
      error: message,
      durationMs: Date.now() - startedAt,
    };
  }
}

/** 构造跳过结果 */
export function skipResult(step, reason) {
  return {
    id: step.id,
    name: step.name,
    status: 'skip',
    summary: reason,
    details: [],
    artifacts: [],
    manualSteps: ['修复前置失败后重跑脚本'],
    error: '',
    durationMs: 0,
  };
}

/** 打印步骤结果 */
export function printResults(results, reportPath, cleanup) {
  for (const result of results) {
    console.log(`[${result.status.toUpperCase()}] ${stepPad(result.id)} ${result.name} :: ${result.summary}`);
    if (result.manualSteps.length > 0) {
      console.log(`  手工步骤: ${result.manualSteps.join('；')}`);
    }
    if (result.artifacts.length > 0) {
      console.log(`  取证: ${result.artifacts.join(', ')}`);
    }
  }
  console.log(`report=${reportPath}`);
  console.log(
    `summary: pass=${results.filter((r) => r.status === 'pass').length} fail=${results.filter((r) => r.status === 'fail').length} skip=${results.filter((r) => r.status === 'skip').length} cleanup=${cleanup.ok ? 'ok' : 'fail'}`,
  );
}
