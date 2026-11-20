/**
 * 扩展同步类 CDP 脚本公共流程：连接宿主页面 → 打开编辑器 surface 窗口 →
 * 连接扩展宿主窗口 → 等待扩展宿主注册日志，并提供断言与诊断工具。
 */
import { connectCdp, connectCdpPage, enableConsole, poll, waitConsole } from './lib.mjs';

/** CDP 求值封装（异常透出为可读信息） */
export function createEvaluator(cdp, tag = 'e2e') {
  return async (expression, timeoutMs = 30_000) => {
    const res = await cdp.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (res?.exceptionDetails) {
      const reason = res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluate 异常';
      throw new Error(`[${tag}] ${reason}`);
    }
    return res?.result?.value;
  };
}

/** 断言记录器（逐条输出 PASS/FAIL 与耗时） */
export function createReporter(tag) {
  /** 断言结果集 */
  const results = [];
  /** 记录一条断言 */
  const check = (name, passed, detail = '', startedAt = 0) => {
    const cost = startedAt ? ` (${Date.now() - startedAt}ms)` : '';
    results.push({ name, passed, detail });
    console.log(`[${passed ? 'PASS' : 'FAIL'}] ${tag} ${name}${cost}${detail ? ` :: ${detail}` : ''}`);
    return passed;
  };
  /** 计时段执行（异常记 FAIL 后继续抛出，由调用方决定中断） */
  const step = async (name, fn) => {
    const startedAt = Date.now();
    const value = await fn();
    console.log(`[STEP] ${tag} ${name} 耗时 ${Date.now() - startedAt}ms`);
    return value;
  };
  return { results, check, step };
}

/** 等待编辑器窗口可交互（yunaShell 与调试钩子就绪） */
async function waitEditorShell(evaluate, tag) {
  await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
  await poll(() => evaluate('Boolean(window.__yunaExtSyncDebug?.app)'), Boolean, 300_000, 2000);
  console.log(`[STEP] ${tag} 编辑器窗口调试钩子已就绪`);
}

/** 工作区根缺失时按脚本目录打开（尽力而为，不阻断断言） */
async function ensureWorkspace(evaluate, workspacePath, tag) {
  const root = await evaluate('window.__yunaExtSyncDebug.app.getWorkspaceRoot()');
  if (root) {
    return root;
  }
  console.log(`[STEP] ${tag} 未打开工作区，按脚本目录打开`);
  const opened = await evaluate(`window.__yunaExtSyncDebug.app.openWorkspace(${JSON.stringify(workspacePath)})`);
  if (!opened) {
    console.warn(`[${tag}] 工作区打开调用未生效（钩子未收到宿主能力）`);
    return '';
  }
  try {
    return await poll(
      () => evaluate('window.__yunaExtSyncDebug.app.getWorkspaceRoot()'),
      (value) => typeof value === 'string' && value.length > 0,
      90_000,
      1000,
    );
  } catch {
    console.warn(`[${tag}] 工作区根等待超时，继续执行断言`);
    return '';
  }
}

/**
 * 打开并连接扩展宿主窗口。
 *
 * 扩展宿主只在 surface=editor 窗口初始化：先经宿主页面打开该窗口，
 * 再从 CDP 页面列表按 surface 参数定位并连接，最后等待注册日志证明初始化完成。
 */
export async function openExtSyncSurface({ port, workspacePath, tag }) {
  const host = await connectCdp(port);
  const hostEval = createEvaluator(host, `${tag}-host`);
  await enableConsole(host);
  await poll(() => hostEval('Boolean(window.yunaShell?.invoke)'), Boolean, 240_000, 2000);
  const opened = await hostEval(`window.yunaShell.invoke('app:openOrFocusWindowSurface', 'editor')`, 60_000);
  console.log(`[STEP] ${tag} 打开编辑器 surface 结果: ${JSON.stringify(opened)}`);
  host.ws.close();

  const editor = await connectCdpPage(port, (url) => /[?&]surface=editor(?:&|$)/.test(url), {
    maxWaitMs: 150_000,
  });
  const evaluate = createEvaluator(editor, tag);
  await enableConsole(editor);
  await waitEditorShell(evaluate, tag);
  const root = await ensureWorkspace(evaluate, workspacePath, tag);
  console.log(`[STEP] ${tag} 编辑器窗口工作区根: ${root || '(空)'}`);
  await waitConsole(editor, /\[ext-host\] 已注册扩展/, 300_000);
  console.log(`[STEP] ${tag} 扩展宿主初始化完成（已捕获注册日志）`);
  return { cdp: editor, evaluate };
}

/** 失败诊断快照（连接仍存活时输出关键 DOM/状态） */
export async function dumpDiagnostics(evaluate, allPages) {
  try {
    const diag = await evaluate(`(() => ({
      href: location.href,
      top: Boolean(document.querySelector('.ref-editor-split-top')),
      bottom: Boolean(document.querySelector('.ref-editor-split-bottom')),
      shellBusy: document.querySelector('.ref-center--editor-shell')?.getAttribute('aria-busy') ?? null,
      bodyText: (document.body?.innerText ?? '').slice(0, 300),
    }))()`);
    console.error('[DIAG-FAIL]', JSON.stringify(diag));
  } catch (error) {
    console.error('[DIAG-FAIL] 求值失败', String(error));
  }
  console.error('[DIAG-PAGES]', JSON.stringify(allPages ?? []));
}

/** 汇总断言结果并设置退出码 */
export function finishReporter(reporter, tag) {
  const failed = reporter.results.filter((item) => !item.passed);
  console.log(`\n[${tag}] 结果：${reporter.results.length - failed.length}/${reporter.results.length} 通过`);
  if (failed.length > 0) {
    console.error(`[${tag}] 失败项：${failed.map((item) => item.name).join(' / ')}`);
    process.exitCode = 1;
  }
}
