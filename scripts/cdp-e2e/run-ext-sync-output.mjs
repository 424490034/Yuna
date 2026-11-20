/**
 * 扩展同步输出域 CDP 校验：内置通道、通道注册、append 内容读取、showChannel 焦点联动。
 * 页面内只经 window.__yunaExtSyncDebug.output 调用服务；可见性用 DOM 断言。
 * 运行：node scripts/cdp-e2e/run-ext-sync-output.mjs
 */
import { createWatchdog, killTree, launchIde, poll, waitReady } from './lib.mjs';
import { createReporter, dumpDiagnostics, finishReporter, openExtSyncSurface } from './ext-sync-surface.mjs';

/** 底部面板 tab 顺序（problems/output/terminal/debug） */
const OUTPUT_TAB_INDEX = 1;
/** 测试扩展通道 id */
const CHANNEL_ID = 'extension-output-yuna.e2e-#1-Wave1 Output';
/** 测试扩展通道日志资源键 */
const LOG_KEY = 'log:///e2e-wave1.log';
/** 测试文本 */
const LINE = 'wave1 line 1';
/** 场景标签 */
const TAG = 'ext-sync-output-e2e';

/** 读取面板与下拉快照 */
const SNAPSHOT = `(() => {
  const panel = document.querySelector('.ref-editor-split-bottom');
  const tabButtons = [...document.querySelectorAll('.ref-editor-panel-terminal-tabs .ref-editor-terminal-tab-main')];
  const activeIndex = tabButtons.findIndex((button) => button.getAttribute('aria-selected') === 'true');
  const select = document.querySelector('.ref-panel-output-channel-select');
  const options = select ? [...select.options].map((option) => ({ value: option.value, label: option.textContent })) : [];
  const output = document.querySelector('.ref-panel-output');
  return {
    panelVisible: Boolean(panel) && (panel.getBoundingClientRect().height ?? 0) > 0,
    activeIndex,
    options,
    selectedValue: select ? select.value : null,
    content: output ? output.textContent : '',
  };
})()`;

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

    const channelsStarted = Date.now();
    const setup = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.output;
      return { channels: api.getChannels(), logCapture: api.isLogCaptureInstalled() };
    })()`);
    const builtinIds = ['yuna.git', 'yuna.tsserver', 'yuna.extHost'];
    reporter.check(
      '内置通道已注册（Git / TypeScript / Extension Host 至少其一）',
      builtinIds.some((id) => setup.channels.some((channel) => channel.id === id)),
      JSON.stringify(setup.channels.map((channel) => channel.label)),
      channelsStarted,
    );

    const captureStarted = Date.now();
    const capture = await poll(() => evaluate('window.__yunaExtSyncDebug.output.isLogCaptureInstalled()'), Boolean, 60_000, 1000).catch(
      () => false,
    );
    reporter.check('日志捕获已安装', capture === true, String(capture), captureStarted);

    const registerStarted = Date.now();
    await evaluate(`window.__yunaExtSyncDebug.output.registerChannel({
      id: ${JSON.stringify(CHANNEL_ID)},
      label: 'Wave1 Output',
      resourceKey: ${JSON.stringify(LOG_KEY)},
    })`);
    const registered = await evaluate('window.__yunaExtSyncDebug.output.getChannels()');
    reporter.check(
      '扩展通道创建成功',
      registered.some((channel) => channel.id === CHANNEL_ID),
      JSON.stringify(registered.map((channel) => channel.label)),
      registerStarted,
    );

    const appendStarted = Date.now();
    const content = await evaluate(`(() => {
      const api = window.__yunaExtSyncDebug.output;
      api.appendLog(${JSON.stringify(LOG_KEY)}, ${JSON.stringify(`${LINE}\n`)});
      api.update(${JSON.stringify(CHANNEL_ID)});
      return api.getContent(${JSON.stringify(CHANNEL_ID)});
    })()`);
    reporter.check('append 文本进入通道内容', String(content).includes(LINE), String(content).slice(0, 120), appendStarted);

    const revealStarted = Date.now();
    const revealed = await evaluate(`(async () => {
      const api = window.__yunaExtSyncDebug.output;
      await api.showChannel(${JSON.stringify(CHANNEL_ID)}, true);
      return { activeId: api.getActiveChannelId(), events: api.getEvents() };
    })()`);
    reporter.check(
      'showChannel 切换活动通道',
      revealed.activeId === CHANNEL_ID && revealed.events.some((event) => event.kind === 'active' && event.id === CHANNEL_ID),
      `activeId=${revealed.activeId}`,
      revealStarted,
    );

    const domStarted = Date.now();
    const snapshot = await poll(
      () => evaluate(SNAPSHOT),
      (state) =>
        state?.panelVisible === true &&
        state?.activeIndex === OUTPUT_TAB_INDEX &&
        (state?.content ?? '').includes(LINE) &&
        (state?.options ?? []).some((option) => option.label === 'Wave1 Output'),
      60_000,
    ).catch(() => null);
    reporter.check(
      'showChannel 后底部 Output 面板可见且回显内容',
      Boolean(snapshot?.panelVisible) && snapshot?.activeIndex === OUTPUT_TAB_INDEX && snapshot.content.includes(LINE),
      JSON.stringify({ activeIndex: snapshot?.activeIndex, content: String(snapshot?.content ?? '').slice(0, 80) }),
      domStarted,
    );
    reporter.check(
      '通道下拉同时列出内置与扩展通道',
      Boolean((snapshot?.options ?? []).some((option) => option.label === 'Wave1 Output')) &&
        (snapshot?.options ?? []).some((option) => option.label === 'Git'),
      JSON.stringify((snapshot?.options ?? []).map((option) => option.label)),
    );

    const disposeStarted = Date.now();
    await evaluate(`window.__yunaExtSyncDebug.output.unregisterChannel(${JSON.stringify(CHANNEL_ID)})`);
    const afterDispose = await poll(
      () => evaluate(SNAPSHOT),
      (state) => !(state?.options ?? []).some((option) => option.label === 'Wave1 Output'),
      30_000,
    ).catch(() => null);
    reporter.check(
      '通道移除后下拉同步消失',
      Boolean(afterDispose) && !(afterDispose.options ?? []).some((option) => option.label === 'Wave1 Output'),
      JSON.stringify((afterDispose?.options ?? []).map((option) => option.label)),
      disposeStarted,
    );

    await evaluate('window.__yunaExtSyncDebug.app.setBottomPanelVisible(false)');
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
