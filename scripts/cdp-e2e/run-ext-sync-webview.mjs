/**
 * 扩展同步 webview 域 CDP 校验：面板 tab 渲染、双向消息、view 容器挂载。
 * 页面内只经 window.__yunaExtSyncDebug 调用服务；tab/iframe 用 DOM 断言。
 * 运行：node scripts/cdp-e2e/run-ext-sync-webview.mjs
 */
import { connectCdp, createWatchdog, killTree, launchIde, poll, waitReady } from './lib.mjs';

/** 面板标题 */
const PANEL_TITLE = 'Webview Panel E2E';
/** 视图标题 */
const VIEW_TITLE = 'Webview View E2E';
/** 视图类型 */
const VIEW_TYPE = 'yuna.e2e.webviewView';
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

/** 读取面板 tab 与 iframe 状态 */
function panelSnapshotExpression(title) {
  return `(() => {
    const title = ${JSON.stringify(title)};
    const tab = [...document.querySelectorAll('.ref-tab-item')].find(
      (item) => (item.querySelector('.ref-tab-label')?.textContent || '').trim() === title,
    );
    const iframe = [...document.querySelectorAll('.ide-webview-panel .ide-webview-iframe')].find(
      (node) => (node.srcdoc || '').includes('webview-probe-marker'),
    );
    return {
      tabExists: Boolean(tab),
      tabTitle: tab ? (tab.querySelector('.ref-tab-label')?.textContent || '').trim() : '',
      iframeExists: Boolean(iframe),
      srcdocHasMarker: Boolean(iframe && (iframe.srcdoc || '').includes('webview-probe-marker')),
    };
  })()`;
}

/** 读取辅助侧栏视图状态 */
function viewSnapshotExpression(title) {
  return `(() => {
    const title = ${JSON.stringify(title)};
    const tab = [...document.querySelectorAll('.ref-auxbar-tab')].find(
      (item) => (item.querySelector('.ref-auxbar-tab-title')?.textContent || '').trim() === title,
    );
    const view = [...document.querySelectorAll('.ide-webview-view')].find(
      (node) => node.getAttribute('aria-label') === title,
    );
    const iframe = view ? view.querySelector('.ide-webview-iframe') : null;
    return {
      tabExists: Boolean(tab),
      viewExists: Boolean(view),
      viewTitle: view ? view.getAttribute('aria-label') : '',
      srcdocHasMarker: Boolean(iframe && (iframe.srcdoc || '').includes('webview-probe-marker')),
    };
  })()`;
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
}

/** 主流程 */
async function main() {
  const watchdog = createWatchdog(10 * 60_000, (message) => console.error('[ext-sync-webview-e2e]', message));
  let launcher = null;
  let cdp = null;
  let panelId = '';
  try {
    launcher = await launchIde();
    const ready = await waitReady(launcher);
    cdp = await connectCdp(ready.cdpPort);
    const evaluate = await createEvaluator(cdp);
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
    await poll(() => evaluate('Boolean(window.__yunaExtSyncDebug?.webview)'), Boolean, 180_000, 2000);
    await prepareSurface(evaluate);

    const opened = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.webview;
      return api.openPanelForTest(${JSON.stringify({ viewType: 'yuna.e2e.webviewPanel', title: PANEL_TITLE, html: WEBVIEW_HTML })});
    })()`);
    panelId = opened.panelId;
    check('webview 面板创建成功', Boolean(panelId), `panelId=${panelId}`);

    const rendered = await poll(
      () => evaluate(panelSnapshotExpression(PANEL_TITLE)),
      (state) => state?.tabExists === true && state?.srcdocHasMarker === true,
      30_000,
    );
    check('面板 tab 标题渲染', rendered.tabExists === true && rendered.tabTitle === PANEL_TITLE, rendered.tabTitle);
    check('setHtml 渲染到 iframe', rendered.srcdocHasMarker === true);

    await evaluate(`window.__yunaExtSyncDebug.webview.sendPanelMessageForTest(${JSON.stringify(panelId)}, { hello: 'host' })`);
    const messaged = await poll(
      () => evaluate(`window.__yunaExtSyncDebug.webview.getPanelMessages(${JSON.stringify(panelId)})`),
      (messages) =>
        Array.isArray(messages) &&
        messages.some((message) => message && message.type === 'ready') &&
        messages.some((message) => message && message.type === 'ack' && String(message.received?.hello) === 'host'),
      20_000,
    );
    check('宿主 → iframe → 宿主消息闭环', Array.isArray(messaged) && messaged.length > 0, JSON.stringify(messaged));

    const panelState = await evaluate('window.__yunaExtSyncDebug.webview.getPanelState()');
    check(
      '面板注册表包含当前面板',
      panelState.panels.some((panel) => panel.panelId === panelId && panel.title === PANEL_TITLE),
      JSON.stringify(panelState),
    );

    await evaluate(`window.__yunaExtSyncDebug.webview.closePanelForTest(${JSON.stringify(panelId)})`);
    const closed = await poll(
      () => evaluate(panelSnapshotExpression(PANEL_TITLE)),
      (state) => state?.tabExists === false,
      20_000,
    );
    check('关闭面板后 tab 消失', closed.tabExists === false);

    const mounted = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.webview;
      return api.mountViewForTest(${JSON.stringify({ viewType: VIEW_TYPE, title: VIEW_TITLE, html: WEBVIEW_HTML })});
    })()`);
    check('webview 视图挂载调用成功', mounted.viewType === VIEW_TYPE, JSON.stringify(mounted));

    const viewTab = await poll(
      () => evaluate(viewSnapshotExpression(VIEW_TITLE)),
      (state) => state?.tabExists === true,
      30_000,
    );
    check('辅助侧栏出现视图容器标题', viewTab.tabExists === true);

    await evaluate(`(() => {
      const title = ${JSON.stringify(VIEW_TITLE)};
      const tab = [...document.querySelectorAll('.ref-auxbar-tab')].find(
        (item) => (item.querySelector('.ref-auxbar-tab-title')?.textContent || '').trim() === title,
      );
      tab?.click();
      return Boolean(tab);
    })()`);
    const viewRendered = await poll(
      () => evaluate(viewSnapshotExpression(VIEW_TITLE)),
      (state) => state?.viewExists === true && state?.srcdocHasMarker === true,
      30_000,
    );
    check('视图内容渲染到 iframe', viewRendered.viewExists === true && viewRendered.srcdocHasMarker === true);

    await evaluate(`window.__yunaExtSyncDebug.webview.unmountViewForTest(${JSON.stringify(VIEW_TYPE)})`);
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
          children: [...(document.querySelector('.ref-editor-center-split')?.children ?? [])].map((node) => node.className),
        }))()`).catch((diagError) => String(diagError));
        console.error('[DIAG-FAIL]', JSON.stringify(diag));
      } catch {
        // 忽略诊断失败
      }
    }
    check('脚本执行', false, error instanceof Error ? error.message : String(error));
  } finally {
    if (panelId) {
      try {
        await cdp?.call('Runtime.evaluate', {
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

  const failed = results.filter((item) => !item.passed);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main();
