/**
 * 扩展同步保存域 CDP 校验：写出桥装配、onWillSave 参与链不中断、官方保存广播路径。
 * 页面内只经 window.__yunaExtSyncDebug.save 调用服务；不依赖扩展激活与真实磁盘写。
 * 运行：node scripts/cdp-e2e/run-ext-sync-save.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR, READY_FILE, createWatchdog, killTree, launchIde, poll, waitReady } from './lib.mjs';
import { createEvaluator, createReporter, dumpDiagnostics, finishReporter, openExtSyncSurface } from './ext-sync-surface.mjs';

/** 场景输出目录 */
const OUT = path.join(CACHE_DIR, 'ext-sync-save');
/** 测试文档（会在 IDE 打开） */
const DOC_FILE = path.join(OUT, 'doc-save.txt');
/** 未打开文档（参与链降级判据） */
const UNOPENED_FILE = path.join(OUT, 'not-opened.txt');
/** 场景标签 */
const TAG = 'ext-sync-save-e2e';

let cdp = null;
let evaluate = null;
let launcher = null;

/** 路径归一（分隔符与大小写无关比较） */
function normalizePath(value) {
  return String(value ?? '').replace(/\\/g, '/').toLowerCase();
}

/** 主流程 */
async function main() {
  const stopWatchdog = createWatchdog(10 * 60_000, (reason) => console.error(`[${TAG}]`, reason));
  const reporter = createReporter(TAG);
  try {
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(DOC_FILE, 'base\n');
    fs.writeFileSync(UNOPENED_FILE, 'orphan\n');
    fs.rmSync(READY_FILE, { force: true });

    launcher = await launchIde();
    const ready = await waitReady(launcher);
    const session = await openExtSyncSurface({ port: ready.cdpPort, workspacePath: process.cwd(), tag: TAG });
    cdp = session.cdp;
    evaluate = session.evaluate;

    const writerStarted = Date.now();
    await poll(() => evaluate('window.__yunaExtSyncDebug.save.isWriterInstalled()'), Boolean, 120_000, 1000);
    reporter.check('写出桥已装配（writeFile 依赖就绪）', true, '', writerStarted);

    const openStarted = Date.now();
    const opened = await evaluate(`window.__yunaExtSyncDebug.save.openDocument(${JSON.stringify(DOC_FILE)})`);
    reporter.check('IDE 打开链路可用（文档模型已创建）', opened === true, `opened=${opened}`, openStarted);

    const willSaveStarted = Date.now();
    let willSaveError = '';
    try {
      await evaluate(`window.__yunaExtSyncDebug.save.runWillSaveParticipants(${JSON.stringify(DOC_FILE)})`, 60_000);
    } catch (error) {
      willSaveError = error instanceof Error ? error.message : String(error);
    }
    reporter.check('runIdeWillSaveParticipants 不抛错', willSaveError === '', willSaveError, willSaveStarted);

    const orphanStarted = Date.now();
    let orphanError = '';
    try {
      await evaluate(`window.__yunaExtSyncDebug.save.runWillSaveParticipants(${JSON.stringify(UNOPENED_FILE)})`, 60_000);
    } catch (error) {
      orphanError = error instanceof Error ? error.message : String(error);
    }
    reporter.check('未打开文件触发参与链不中断', orphanError === '', orphanError, orphanStarted);

    const notifyStarted = Date.now();
    const notifyError = await evaluate(
      `window.__yunaExtSyncDebug.save.notifySavedForTest(${JSON.stringify(DOC_FILE)}).then(() => '')`,
      60_000,
    ).catch((error) => (error instanceof Error ? error.message : String(error)));
    const savedEvents = await poll(
      () => evaluate('window.__yunaExtSyncDebug.save.getSavedEvents()'),
      (events) => Array.isArray(events) && events.some((item) => normalizePath(item) === normalizePath(DOC_FILE)),
      30_000,
      500,
    ).catch(() => []);
    reporter.check(
      '官方保存广播路径可达（didSave 事件）',
      notifyError === '' && Array.isArray(savedEvents) && savedEvents.length > 0,
      `events=${JSON.stringify(savedEvents)}`,
      notifyStarted,
    );
  } catch (error) {
    reporter.check('脚本执行', false, error instanceof Error ? error.message : String(error));
    if (cdp) {
      await dumpDiagnostics(evaluate ?? createEvaluator(cdp, TAG), cdp.allPages);
    }
  } finally {
    try {
      cdp?.ws?.close();
    } catch {
      // 忽略连接关闭异常
    }
    killTree(launcher?.pid);
    fs.rmSync(READY_FILE, { force: true });
    stopWatchdog();
  }
  finishReporter(reporter, TAG);
}

main().catch((error) => {
  console.error(`[${TAG}][FAIL]`, error);
  process.exitCode = 1;
});
