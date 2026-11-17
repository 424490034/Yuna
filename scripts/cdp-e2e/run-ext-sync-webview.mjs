/**
 * 扩展同步 webview 域 CDP 校验：面板 tab 渲染、iframe 承载、双向消息、关闭回收与视图挂载。
 * 页面内只经 window.__yunaExtSyncDebug.webview 调用服务；tab/iframe 用 DOM 断言。
 * 运行：node scripts/cdp-e2e/run-ext-sync-webview.mjs
 */
import { createWatchdog, killTree, launchIde, poll, sleep, waitReady } from './lib.mjs';
import { createReporter, dumpDiagnostics, finishReporter, openExtSyncSurface } from './ext-sync-surface.mjs';

/** 面板标题 */
const PANEL_TITLE = 'Webview Panel E2E';
/** 视图标题 */
const VIEW_TITLE = 'Webview View E2E';
/** 视图类型 */
const VIEW_TYPE = 'yuna.e2e.webviewView';
/** 场景标签 */
const TAG = 'ext-sync-webview-e2e';
/** iframe 测试页面（标记 + 双向消息探针） */
const WEBVIEW_HTML = `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"><title>webview-probe</title></head>
  <body>
    <div id="webview-probe-marker">webview-probe-marker</div>
    <script>
      var vscode = acquireVsCodeApi();
      window.addEventListener('message', function (event) {
        document.body.setAttribute('data-received', JSON.stringify(event.data));
        vscode.postMessage({ type: 'ack', received: event.data });
      });
      vscode.postMessage({ type: 'ready' });
    </script>
  </body>
</html>`;

/** 读取面板 tab 与 iframe 状态 */
const PANEL_SNAPSHOT = `(() => {
  const title = ${JSON.stringify(PANEL_TITLE)};
  const tab = [...document.querySelectorAll('.ref-tab-item')].find(
    (item) => (item.querySelector('.ref-tab-label')?.textContent || '').trim() === title,
  );
  const iframes = [...document.querySelectorAll('iframe')];
  const probe = iframes.find((node) => (node.srcdoc || '').includes('webview-probe-marker'));
  return {
    tabExists: Boolean(tab),
    tabTitle: tab ? (tab.querySelector('.ref-tab-label')?.textContent || '').trim() : '',
    iframeCount: iframes.length,
    probeIframe: Boolean(probe),
  };
})()`;

let cdp = null;
let evaluate = null;
let launcher = null;

/** 主流程 */
async function main() {
  const watchdog = createWatchdog(10 * 60_000, (message) => console.error(`[${TAG}]`, message));
  const reporter = createReporter(TAG);
  let panelId = '';
  try {
    launcher = await launchIde();
    const ready = await waitReady(launcher);
    const session = await openExtSyncSurface({ port: ready.cdpPort, workspacePath: process.cwd(), tag: TAG });
    cdp = session.cdp;
    evaluate = session.evaluate;

    const createStarted = Date.now();
    const opened = await evaluate(`window.__yunaExtSyncDebug.webview.createPanelForTest(${JSON.stringify({
      viewType: 'yuna.e2e.webviewPanel',
      title: PANEL_TITLE,
      html: WEBVIEW_HTML,
    })})`);
    panelId = opened?.panelId ?? '';
    reporter.check('createPanelForTest 创建面板', Boolean(panelId), `panelId=${panelId}`, createStarted);

    const domStarted = Date.now();
    const rendered = await poll(
      () => evaluate(PANEL_SNAPSHOT),
      (state) => state?.tabExists === true && state?.probeIframe === true,
      60_000,
    ).catch(() => null);
    reporter.check(
      '编辑器 tab 出现且标题正确',
      rendered?.tabExists === true && rendered?.tabTitle === PANEL_TITLE,
      `tabTitle=${rendered?.tabTitle ?? ''}`,
      domStarted,
    );
    reporter.check('iframe 存在并承载面板 HTML', rendered?.probeIframe === true, `iframeCount=${rendered?.iframeCount ?? 0}`);

    const stateStarted = Date.now();
    const panelState = await evaluate('window.__yunaExtSyncDebug.webview.getPanelState()');
    reporter.check(
      '面板注册表包含当前面板',
      (panelState?.panels ?? []).some((panel) => panel.panelId === panelId && panel.title === PANEL_TITLE),
      JSON.stringify(panelState),
      stateStarted,
    );

    const messageStarted = Date.now();
    const readyMessages = await poll(
      () => evaluate(`window.__yunaExtSyncDebug.webview.getPanelMessages(${JSON.stringify(panelId)})`),
      (messages) => Array.isArray(messages) && messages.some((message) => message && message.type === 'ready'),
      30_000,
    ).catch(() => null);
    await sleep(300);
    const posted = await evaluate(
      `window.__yunaExtSyncDebug.webview.sendPanelMessageForTest(${JSON.stringify(panelId)}, { hello: 'host' })`,
    );
    const ackMessages = await poll(
      () => evaluate(`window.__yunaExtSyncDebug.webview.getPanelMessages(${JSON.stringify(panelId)})`),
      (messages) =>
        Array.isArray(messages) &&
        messages.some((message) => message && message.type === 'ack' && String(message.received?.hello) === 'host'),
      30_000,
    ).catch(() => null);
    reporter.check(
      '宿主 → iframe → 宿主消息闭环',
      Array.isArray(readyMessages) && posted === true && Array.isArray(ackMessages) && ackMessages.length > 0,
      `ready=${Array.isArray(readyMessages)} posted=${posted} ack=${Array.isArray(ackMessages)}`,
      messageStarted,
    );

    const closeStarted = Date.now();
    await evaluate(`window.__yunaExtSyncDebug.webview.closePanelForTest(${JSON.stringify(panelId)})`);
    const closed = await poll(() => evaluate(PANEL_SNAPSHOT), (state) => state?.tabExists === false, 30_000).catch(
      () => null,
    );
    const stateClosed = await evaluate('window.__yunaExtSyncDebug.webview.getPanelState()');
    reporter.check(
      'closePanelForTest 后 tab 与注册表回收',
      closed?.tabExists === false && (stateClosed?.panels ?? []).every((panel) => panel.panelId !== panelId),
      JSON.stringify({ tab: closed?.tabExists, count: stateClosed?.count }),
      closeStarted,
    );
    panelId = '';

    const viewStarted = Date.now();
    const mounted = await evaluate(
      `window.__yunaExtSyncDebug.webview.mountViewForTest(${JSON.stringify({
        viewType: VIEW_TYPE,
        title: VIEW_TITLE,
        html: WEBVIEW_HTML,
      })})`,
    );
    reporter.check(
      'mountViewForTest 挂载 webview 视图',
      mounted?.viewType === VIEW_TYPE && Boolean(mounted?.webviewId),
      JSON.stringify(mounted),
      viewStarted,
    );
    await evaluate(`window.__yunaExtSyncDebug.webview.unmountViewForTest(${JSON.stringify(VIEW_TYPE)})`);
    const afterUnmount = await evaluate('window.__yunaExtSyncDebug.webview.getPanelState()');
    reporter.check('unmountViewForTest 释放视图', typeof afterUnmount?.count === 'number', JSON.stringify(afterUnmount));
  } catch (error) {
    reporter.check('脚本执行', false, error instanceof Error ? error.message : String(error));
    if (cdp) {
      await dumpDiagnostics(evaluate, cdp.allPages);
    }
  } finally {
    if (panelId && cdp) {
      try {
        await cdp.call('Runtime.evaluate', {
          expression: `window.__yunaExtSyncDebug?.webview?.closePanelForTest(${JSON.stringify(panelId)})`,
          returnByValue: true,
        });
      } catch {
        // 忽略清理失败
      }
    }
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
