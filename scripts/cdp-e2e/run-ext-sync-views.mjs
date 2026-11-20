/**
 * 扩展同步视图域 CDP 校验：openView 联动底部面板、closeView 收起面板、显隐查询与 DOM 一致。
 * 页面内只经 window.__yunaExtSyncDebug.views 调用服务；面板可见性用 DOM 断言。
 * 运行：node scripts/cdp-e2e/run-ext-sync-views.mjs
 */
import { createWatchdog, killTree, launchIde, poll, waitReady } from './lib.mjs';
import { createReporter, dumpDiagnostics, finishReporter, openExtSyncSurface } from './ext-sync-surface.mjs';

/** 底部面板 tab 顺序（problems/output/terminal/debug） */
const PANEL_TAB_INDEX = { problems: 0, output: 1 };
/** 视图 id */
const VIEW_OUTPUT = 'workbench.panel.output';
const VIEW_PROBLEMS = 'workbench.panel.markers';
/** 场景标签 */
const TAG = 'ext-sync-views-e2e';

/** 读取面板可见性与视图显隐快照 */
const SNAPSHOT = `(() => {
  const panel = document.querySelector('.ref-editor-split-bottom');
  const tabButtons = [...document.querySelectorAll('.ref-editor-panel-terminal-tabs .ref-editor-terminal-tab-main')];
  const activeIndex = tabButtons.findIndex((button) => button.getAttribute('aria-selected') === 'true');
  const api = window.__yunaExtSyncDebug.views;
  return {
    panelVisible: Boolean(panel) && (panel.getBoundingClientRect().height ?? 0) > 0,
    outputPanelMounted: Boolean(document.querySelector('.ref-panel-output')),
    activeIndex,
    outputVisible: api.isViewVisible(${JSON.stringify(VIEW_OUTPUT)}),
    problemsVisible: api.isViewVisible(${JSON.stringify(VIEW_PROBLEMS)}),
    visibleViews: api.getVisibleViewIds(),
    events: api.getEvents(),
  };
})()`;

/** 事件存在判定 */
function hasEvent(snapshot, id, visible) {
  return (snapshot?.events ?? []).some((event) => event.id === id && event.visible === visible);
}

let cdp = null;
let evaluate = null;
let launcher = null;

/** 主流程 */
async function main() {
  const watchdog = createWatchdog(10 * 60_000, (message) => console.error(`[${TAG}]`, message));
  const reporter = createReporter(TAG);
  try {
    launcher = await launchIde();
    const ready = await waitReady(launcher);
    const session = await openExtSyncSurface({ port: ready.cdpPort, workspacePath: process.cwd(), tag: TAG });
    cdp = session.cdp;
    evaluate = session.evaluate;

    const openStarted = Date.now();
    await evaluate(`window.__yunaExtSyncDebug.views.openView(${JSON.stringify(VIEW_OUTPUT)}, true)`);
    const outputState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) =>
        snapshot?.panelVisible === true &&
        snapshot?.activeIndex === PANEL_TAB_INDEX.output &&
        snapshot?.outputVisible === true &&
        hasEvent(snapshot, VIEW_OUTPUT, true),
      60_000,
    ).catch(() => null);
    reporter.check(
      'openView(output) 显示底部面板并切到输出 tab',
      Boolean(outputState?.panelVisible) &&
        outputState?.activeIndex === PANEL_TAB_INDEX.output &&
        outputState?.outputPanelMounted === true,
      JSON.stringify({ activeIndex: outputState?.activeIndex, mounted: outputState?.outputPanelMounted }),
      openStarted,
    );
    reporter.check(
      'isViewVisible(output) 与 DOM 可见状态一致',
      outputState?.outputVisible === true && outputState?.panelVisible === true,
      JSON.stringify({ visible: outputState?.outputVisible, panel: outputState?.panelVisible }),
    );

    const problemsStarted = Date.now();
    await evaluate(`window.__yunaExtSyncDebug.views.openView(${JSON.stringify(VIEW_PROBLEMS)}, true)`);
    const problemsState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) =>
        snapshot?.activeIndex === PANEL_TAB_INDEX.problems &&
        snapshot?.problemsVisible === true &&
        snapshot?.outputVisible === false &&
        hasEvent(snapshot, VIEW_PROBLEMS, true) &&
        hasEvent(snapshot, VIEW_OUTPUT, false),
      60_000,
    ).catch(() => null);
    reporter.check(
      'openView(markers) 切换 tab 并广播显隐事件',
      problemsState?.activeIndex === PANEL_TAB_INDEX.problems &&
        problemsState?.problemsVisible === true &&
        problemsState?.outputVisible === false,
      JSON.stringify({ activeIndex: problemsState?.activeIndex, events: (problemsState?.events ?? []).slice(-4) }),
      problemsStarted,
    );

    const closeStarted = Date.now();
    await evaluate(`window.__yunaExtSyncDebug.views.openView(${JSON.stringify(VIEW_OUTPUT)}, true)`);
    await poll(() => evaluate(SNAPSHOT), (snapshot) => snapshot?.outputVisible === true, 30_000, 500).catch(() => null);
    await evaluate(`window.__yunaExtSyncDebug.views.closeView(${JSON.stringify(VIEW_OUTPUT)})`);
    const closedState = await poll(
      () => evaluate(SNAPSHOT),
      (snapshot) =>
        snapshot?.panelVisible === false &&
        snapshot?.outputVisible === false &&
        hasEvent(snapshot, VIEW_OUTPUT, false),
      30_000,
    ).catch(() => null);
    reporter.check(
      'closeView(output) 收起面板且视图不可见',
      closedState?.panelVisible === false && closedState?.outputVisible === false,
      JSON.stringify({ panel: closedState?.panelVisible, visible: closedState?.outputVisible }),
      closeStarted,
    );
    reporter.check(
      'closeView 后可见视图集合不含 output',
      !(closedState?.visibleViews ?? []).includes(VIEW_OUTPUT),
      JSON.stringify(closedState?.visibleViews ?? []),
    );
  } catch (error) {
    reporter.check('脚本执行', false, error instanceof Error ? error.message : String(error));
    if (cdp) {
      await dumpDiagnostics(evaluate, cdp.allPages);
    }
  } finally {
    try {
      cdp?.ws?.close();
    } catch {
      // 忽略连接关闭异常
    }
    killTree(launcher?.pid);
    watchdog();
  }
  finishReporter(reporter, TAG);
}

main().catch((error) => {
  console.error(`[${TAG}][FAIL]`, error);
  process.exitCode = 1;
});
