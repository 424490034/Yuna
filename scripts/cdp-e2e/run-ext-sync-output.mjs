/**
 * 扩展同步输出域 CDP 校验：通道注册 → 日志增量 → showChannel → Output 面板回显 → 注销同步。
 * 页面内只经 window.__yunaExtSyncDebug 调用服务；可见性用 DOM 断言。
 * 运行：node scripts/cdp-e2e/run-ext-sync-output.mjs
 */
import { connectCdp, createWatchdog, killTree, launchIde, poll, waitReady } from './lib.mjs';

/** 底部面板 tab 顺序（problems/output/terminal/debug） */
const PANEL_TAB_INDEX = { problems: 0, output: 1, terminal: 2, debug: 3 };
/** 测试扩展通道 id */
const CHANNEL_ID = 'extension-output-yuna.e2e-#1-Wave1 Output';
/** 测试扩展通道日志资源键 */
const LOG_KEY = 'log:///e2e-wave1.log';
/** 测试文本 */
const LINE = 'wave1 line 1';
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

/** 读取面板与下拉快照 */
const SNAPSHOT = `(() => {
  const panel = document.querySelector('.ref-editor-split-bottom');
  const tabButtons = [...document.querySelectorAll('.ref-editor-panel-terminal-tabs .ref-editor-terminal-tab-main')];
  const activeIndex = tabButtons.findIndex((button) => button.getAttribute('aria-selected') === 'true');
  const select = document.querySelector('.ref-panel-output-channel-select');
  const options = select ? [...select.options].map((option) => ({ value: option.value, label: option.textContent })) : [];
  const content = document.querySelector('.ref-panel-output-text');
  return {
    panelVisible: Boolean(panel) && (panel.getBoundingClientRect().height ?? 0) > 0,
    activeIndex,
    options,
    selectedValue: select ? select.value : null,
    content: content ? content.textContent : '',
  };
})()`;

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
  const watchdog = createWatchdog(10 * 60_000, (message) => console.error('[ext-sync-output-e2e]', message));
  let launcher = null;
  let cdp = null;
  try {
    launcher = await launchIde();
    const ready = await waitReady(launcher);
    cdp = await connectCdp(ready.cdpPort);
    const evaluate = await createEvaluator(cdp);
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
    await poll(() => evaluate('Boolean(window.__yunaExtSyncDebug?.output)'), Boolean, 180_000, 2000);
    await prepareSurface(evaluate);

    const setup = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.output;
      return { channels: api.getChannels(), logCapture: api.isLogCaptureInstalled() };
    })()`);
    check(
      '内置通道已注册（Git / TypeScript / Extension Host）',
      ['yuna.git', 'yuna.tsserver', 'yuna.extHost'].every((id) => setup.channels.some((c) => c.id === id)),
      JSON.stringify(setup.channels.map((c) => c.label)),
    );
    await poll(() => evaluate('window.__yunaExtSyncDebug.output.isLogCaptureInstalled()'), Boolean, 60_000, 1000)
      .then(() => check('日志捕获已安装', true))
      .catch((error) => check('日志捕获已安装', false, String(error.message)));

    const registered = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.output;
      api.registerChannel({ id: ${JSON.stringify(CHANNEL_ID)}, label: 'Wave1 Output', resourceKey: ${JSON.stringify(LOG_KEY)} });
      return { channels: api.getChannels() };
    })()`);
    check('扩展通道创建成功', registered.channels.some((c) => c.id === CHANNEL_ID));
    check(
      '通道描述含内置与扩展通道',
      registered.channels.some((c) => c.label === 'Wave1 Output') && registered.channels.some((c) => c.label === 'Git'),
      JSON.stringify(registered.channels.map((c) => c.label)),
    );

    const appended = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.output;
      api.appendLog(${JSON.stringify(LOG_KEY)}, ${JSON.stringify(`${LINE}\n`)});
      api.update(${JSON.stringify(CHANNEL_ID)});
      return { content: api.getContent(${JSON.stringify(CHANNEL_ID)}) };
    })()`);
    check('append 文本进入通道内容', appended.content.includes(LINE), String(appended.content).slice(0, 120));

    const revealed = await evaluate(`(async () => {
      const api = window.__yunaExtSyncDebug.output;
      await api.showChannel(${JSON.stringify(CHANNEL_ID)}, true);
      return {
        activeId: api.getActiveChannelId(),
        preserveFocus: api.getLastRevealPreserveFocus(),
        events: api.getEvents(),
      };
    })()`);
    check('showChannel 设置活动通道', revealed.activeId === CHANNEL_ID, String(revealed.activeId));
    check('showChannel preserveFocus 语义透传', revealed.preserveFocus === true, String(revealed.preserveFocus));
    check(
      '活动通道事件触发',
      revealed.events.some((event) => event.kind === 'active' && event.id === CHANNEL_ID),
      JSON.stringify(revealed.events.slice(-5)),
    );

    const snapshot = await poll(
      () => evaluate(SNAPSHOT),
      (state) =>
        state?.panelVisible === true &&
        state?.activeIndex === PANEL_TAB_INDEX.output &&
        (state?.content ?? '').includes(LINE),
      30_000,
    );
    check(
      'showChannel 聚焦 Output 视图',
      snapshot.panelVisible === true && snapshot.activeIndex === PANEL_TAB_INDEX.output,
      `activeIndex=${snapshot.activeIndex}`,
    );
    check('面板内容回显扩展 append 文本', snapshot.content.includes(LINE), String(snapshot.content).slice(0, 120));
    check(
      '下拉同时列出内置与扩展通道',
      snapshot.options.some((option) => option.label === 'Wave1 Output') &&
        snapshot.options.some((option) => option.label === 'Git'),
      JSON.stringify(snapshot.options.map((option) => option.label)),
    );

    await evaluate(`window.__yunaExtSyncDebug.output.unregisterChannel(${JSON.stringify(CHANNEL_ID)})`);
    const afterDispose = await poll(
      () => evaluate(SNAPSHOT),
      (state) => !(state?.options ?? []).some((option) => option.label === 'Wave1 Output'),
      20_000,
    );
    check(
      '通道移除后下拉同步消失',
      !afterDispose.options.some((option) => option.label === 'Wave1 Output'),
      JSON.stringify(afterDispose.options.map((option) => option.label)),
    );

    // 清理：收起输出视图
    await evaluate(`window.__yunaExtSyncDebug.views.closeView('workbench.panel.output')`);
  } catch (error) {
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
