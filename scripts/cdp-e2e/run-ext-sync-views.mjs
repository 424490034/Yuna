/**
 * 扩展同步视图域 CDP 校验：openView/closeView 与底部面板显隐、tab 切换双向联动。
 * 页面内只经 window.__yunaExtSyncDebug 调用服务；面板可见性用 DOM 断言。
 * 运行：node scripts/cdp-e2e/run-ext-sync-views.mjs
 */
import { connectCdp, createWatchdog, killTree, launchIde, poll, waitReady } from './lib.mjs';

/** 底部面板 tab 顺序（problems/output/terminal/debug） */
const PANEL_TAB_INDEX = { problems: 0, output: 1, terminal: 2, debug: 3 };
/** 视图 id */
const VIEW_OUTPUT = 'workbench.panel.output';
const VIEW_PROBLEMS = 'workbench.panel.markers';
const VIEW_DEBUG = 'workbench.panel.debug';
/** 断言结果 */
const results = [];

/** 记录断言 */
function check(name, passed, detail = '') {
  results.push({ name, passed, detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name}${detail ? ` :: ${detail}` : ''}`);
}

/** CDP 求值封装 */
async function createEvaluator(cdp) {
  return async (expression, timeoutMs = 30_000) => {
    const res = await cdp.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluate 异常');
    }
    return res?.result?.value;
  };
}

/** 读取面板可见性与视图显隐快照 */
const SNAPSHOT = `(() => {
  const panel = document.querySelector('.ref-editor-split-bottom');
  const tabButtons = [...document.querySelectorAll('.ref-editor-panel-terminal-tabs .ref-editor-terminal-tab-main')];
  const activeIndex = tabButtons.findIndex((button) => button.getAttribute('aria-selected') === 'true');
  const api = window.__yunaExtSyncDebug.views;
  return {
    panelVisible: Boolean(panel) && (panel.getBoundingClientRect().height ?? 0) > 0,
    activeIndex,
    outputVisible: api.isViewVisible(${JSON.stringify(VIEW_OUTPUT)}),
    problemsVisible: api.isViewVisible(${JSON.stringify(VIEW_PROBLEMS)}),
    debugVisible: api.isViewVisible(${JSON.stringify(VIEW_DEBUG)}),
    visibleViews: api.getVisibleViewIds(),
    events: api.getEvents(),
  };
})()`;

/** 判断事件是否存在 */
function hasEvent(snapshot, id, visible) {
  return (snapshot?.events ?? []).some((event) => event.id === id && event.visible === visible);
}

/** 准备编辑器布局与工作区 */
async function prepareSurface(evaluate) {
  if (!(await evaluate('window.__yunaExtSyncDebug.app.getWorkspaceRoot()'))) {
    console.log('[STEP] 未打开工作区，按脚本目录打开');
    await evaluate(`window.__yunaExtSyncDebug.app.openWorkspace(${JSON.stringify(process.cwd())})`);
    await poll(
      () => evaluate('window.__yunaExtSyncDebug.app.getWorkspaceRoot()'),
      (root) => typeof root === 'string' && root.length > 0,
      120_000,
      1000,
    );
  }
  await evaluate('window.__yunaExtSyncDebug.app.ensureEditorLayout()');
  await poll(() => evaluate('window.__yunaExtSyncDebug.app.getLayoutMode()'), (mode) => mode === 'editor', 30_000);
  console.log('[STEP] 等待编辑器面板加载');
  await poll(() => evaluate(`Boolean(document.querySelector('.ref-editor-split-top'))`), Boolean, 240_000, 2000);
  await evaluate('window.__yunaExtSyncDebug.app.setBottomPanelVisible(true)');
  await poll(() => evaluate(`Boolean(document.querySelector('.ref-editor-split-bottom'))`), Boolean, 60_000, 1000);
}

/** 主流程 */
async function main() {
  const watchdog = createWatchdog(10 * 60_000, (message) => console.error('[ext-sync-views-e2e]', message));
  let launcher = null;
  let cdp = null;
  try {
    launcher = await launchIde();
    const ready = await waitReady(launcher);
    cdp = await connectCdp(ready.cdpPort);
    const evaluate = await createEvaluator(cdp);
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
    await poll(() => evaluate('Boolean(window.__yunaExtSyncDebug?.views)'), Boolean, 180_000, 2000);
    await prepareSurface(evaluate);

    await evaluate(`window.__yunaExtSyncDebug.views.openView(${JSON.stringify(VIEW_OUTPUT)}, true)`);
    const outputState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) =>
        snapshot?.panelVisible === true &&
        snapshot?.activeIndex === PANEL_TAB_INDEX.output &&
        snapshot?.outputVisible === true,
      30_000,
    );
    check(
      'openView(output) 联动面板与事件',
      outputState.panelVisible === true && outputState.activeIndex === PANEL_TAB_INDEX.output,
      JSON.stringify({ activeIndex: outputState.activeIndex, outputVisible: outputState.outputVisible }),
    );

    await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('.ref-editor-panel-terminal-tabs .ref-editor-terminal-tab-main')];
      buttons[${PANEL_TAB_INDEX.problems}]?.click();
      return true;
    })()`);
    const problemsState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) =>
        snapshot?.activeIndex === PANEL_TAB_INDEX.problems &&
        snapshot?.problemsVisible === true &&
        snapshot?.outputVisible === false &&
        hasEvent(snapshot, VIEW_PROBLEMS, true),
      30_000,
    );
    check(
      '面板切 problems 反向同步服务',
      problemsState.problemsVisible === true && problemsState.outputVisible === false,
      JSON.stringify({ problemsVisible: problemsState.problemsVisible, outputVisible: problemsState.outputVisible }),
    );

    await evaluate(`window.__yunaExtSyncDebug.views.openView(${JSON.stringify(VIEW_DEBUG)}, true)`);
    const debugState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) => snapshot?.activeIndex === PANEL_TAB_INDEX.debug && hasEvent(snapshot, VIEW_DEBUG, true),
      30_000,
    );
    check('openView(debug) 切到调试 tab', debugState.activeIndex === PANEL_TAB_INDEX.debug, `activeIndex=${debugState.activeIndex}`);

    await evaluate(`window.__yunaExtSyncDebug.views.closeView(${JSON.stringify(VIEW_DEBUG)})`);
    const closedState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) => snapshot?.debugVisible === false && hasEvent(snapshot, VIEW_DEBUG, false),
      30_000,
    );
    check(
      'closeView(debug) 广播不可见',
      closedState.debugVisible === false && hasEvent(closedState, VIEW_DEBUG, false),
      JSON.stringify({ debugVisible: closedState.debugVisible }),
    );

    // 清理：确保底部面板收起
    await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.views;
      api.closeView(${JSON.stringify(VIEW_OUTPUT)});
      api.closeView(${JSON.stringify(VIEW_PROBLEMS)});
      return true;
    })()`);
  } catch (error) {
    if (cdp) {
      try {
        const evaluate = await createEvaluator(cdp);
        const diag = await evaluate(`(() => ({
          href: location.href,
          mode: window.__yunaExtSyncDebug?.app?.getLayoutMode?.(),
          root: window.__yunaExtSyncDebug?.app?.getWorkspaceRoot?.(),
          busy: document.querySelector('.ref-center--editor-shell')?.getAttribute('aria-busy') ?? null,
          top: Boolean(document.querySelector('.ref-editor-split-top')),
          welcome: Boolean(document.querySelector('.ref-welcome')),
          children: [...(document.querySelector('.ref-editor-center-split')?.children ?? [])].map((node) => node.className),
        }))()`).catch((diagError) => String(diagError));
        console.error('[DIAG-FAIL]', JSON.stringify(diag));
      } catch {
        // 忽略诊断失败
      }
    }
    check('脚本执行', false, error instanceof Error ? error.message : String(error));
  } finally {
    try {
      cdp?.ws?.close();
    } catch {
      // 忽略连接关闭异常
    }
    killTree(launcher?.pid);
    watchdog();
  }

  const failed = results.filter((item) => !item.passed);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main();
