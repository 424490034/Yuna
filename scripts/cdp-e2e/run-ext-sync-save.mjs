/**
 * 扩展同步保存域 CDP 校验：document.save() 落盘 + onWillSaveTextDocument 改写 + IDE Ctrl+S 触发。
 * 打开文档与写出桥探测经 window.__yunaExtSyncDebug.save；扩展激活走页面内绝对路径动态导入。
 * 运行：node scripts/cdp-e2e/run-ext-sync-save.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR, READY_FILE, connectCdp, createWatchdog, killTree, launchIde, poll, sleep, waitReady } from './lib.mjs';

/** 场景输出目录 */
const OUT = path.join(CACHE_DIR, 'ext-sync-save');
/** 测试扩展目录 */
const EXT_DIR = path.join(OUT, 'extension');
/** 扩展结果文件 */
const RESULT_FILE = path.join(OUT, 'result.json');
/** onWillSave 事件日志 */
const EVENTS_FILE = path.join(OUT, 'events.log');
/** 测试扩展 id */
const EXT_ID = 'yuna-test.ext-sync-save';
/** 文档保存目标 */
const DOC_FILE = path.join(OUT, 'doc-save.txt');
/** IDE Ctrl+S 目标 */
const CTRL_FILE = path.join(OUT, 'ctrl-s.txt');

let cdp = null;
let launcher = null;

/** CDP 求值封装 */
async function evaluate(expression, timeoutMs = 30_000) {
  const res = await cdp.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (res?.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluate 异常');
  }
  return res?.result?.value;
}

/** 生成测试扩展代码（document.save + onWillSave 改写并写入结果） */
function buildExtensionSource() {
  return `const vscode = require('vscode');
const fs = require('fs');
const OUT = ${JSON.stringify(OUT)};
const RESULT = ${JSON.stringify(RESULT_FILE)};
const EVENTS = ${JSON.stringify(EVENTS_FILE)};
const DOC_FILE = ${JSON.stringify(DOC_FILE)};
const CTRL_FILE = ${JSON.stringify(CTRL_FILE)};

/** 追加事件日志 */
function appendEvent(name, detail) {
  fs.appendFileSync(EVENTS, JSON.stringify({ name, detail, at: Date.now() }) + '\\n');
}

/** 合并写结果文件 */
function writeResult(patch) {
  let current = {};
  try { current = JSON.parse(fs.readFileSync(RESULT, 'utf8')); } catch { current = {}; }
  fs.writeFileSync(RESULT, JSON.stringify({ ...current, ...patch }, null, 2));
}

/** 读取磁盘文本 */
function readDisk(absPath) {
  return Buffer.from(fs.readFileSync(absPath)).toString('utf8');
}

/** 等待文档同步进扩展宿主 */
async function waitDocument(uri, maxMs = 20_000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const existing = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
    if (existing) return existing;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('document-not-synced: ' + uri.toString());
}

/** 通过 WorkspaceEdit 写入内容 */
async function insertText(uri, text) {
  const edit = new vscode.WorkspaceEdit();
  edit.insert(uri, new vscode.Position(0, 0), text);
  return vscode.workspace.applyEdit(edit);
}

async function activate() {
  const sub = vscode.workspace.onWillSaveTextDocument((event) => {
    if (!event.document.uri.fsPath.startsWith(OUT)) return;
    appendEvent('willSave', { path: event.document.uri.fsPath, reason: event.reason });
    event.waitUntil(Promise.resolve([
      vscode.TextEdit.insert(new vscode.Position(0, 0), '/* onWillSave */ '),
    ]));
  });

  fs.writeFileSync(DOC_FILE, 'base' + '\\n');
  const docUri = vscode.Uri.file(DOC_FILE);
  await insertText(docUri, 'edited ');
  const doc = await waitDocument(docUri);
  const saveOk = await doc.save();
  const disk = readDisk(DOC_FILE);
  writeResult({
    documentSave: {
      saveOk,
      editedApplied: disk.includes('edited base'),
      willSaveApplied: disk.includes('/* onWillSave */'),
      disk,
    },
  });

  fs.writeFileSync(CTRL_FILE, 'ctrl-base' + '\\n');
  const ctrlUri = vscode.Uri.file(CTRL_FILE);
  await insertText(ctrlUri, 'ctrl-edit ');
  await waitDocument(ctrlUri);
  writeResult({ ctrlTargetReady: true });
  return { dispose: () => sub.dispose() };
}

function deactivate() {}
module.exports = { activate, deactivate };
`;
}

/** 写入测试扩展（清单 + 入口） */
function prepareExtension() {
  fs.mkdirSync(EXT_DIR, { recursive: true });
  const manifest = {
    name: 'ext-sync-save',
    publisher: 'yuna-test',
    version: '1.0.0',
    engines: { vscode: '*' },
    main: './extension.js',
    activationEvents: ['onStartupFinished'],
  };
  fs.writeFileSync(path.join(EXT_DIR, 'package.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(EXT_DIR, 'extension.js'), buildExtensionSource());
  return manifest;
}

/** 页面内注册并激活测试扩展 */
async function activateTestExtension(manifest) {
  return evaluate(`(async () => {
    const entry = await import('/packages/ide/src/features/yuna/extensions/extHostEntry.ts');
    const manifest = ${JSON.stringify(manifest)};
    await entry.bootstrapExtHost({
      listInstalled: async () => [{
        id: ${JSON.stringify(EXT_ID)},
        version: '1.0.0',
        enabled: true,
        installPath: ${JSON.stringify(EXT_DIR)},
        hasMainEntry: true,
      }],
      statPath: async () => ({ exists: true, isDirectory: false, size: 0, children: [] }),
      readManifest: async () => manifest,
      log: (message) => console.log('[ext-sync-save-e2e]', message),
    });
    await entry.activateExtensionByEvent('onStartupFinished');
    return true;
  })()`, 60_000);
}

/** 派发 IDE Ctrl+S */
async function dispatchCtrlS() {
  await cdp.call('Runtime.evaluate', {
    expression: `document.querySelector('.monaco-editor textarea')?.focus()`,
    returnByValue: true,
  });
  const key = { modifiers: 2, windowsVirtualKeyCode: 83, nativeVirtualKeyCode: 83, code: 'KeyS', key: 's' };
  await cdp.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
  await cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

/** 主流程 */
async function main() {
  const stopWatchdog = createWatchdog(10 * 60_000, (reason) => console.error('[ext-sync-save-e2e]', reason));
  try {
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.rmSync(READY_FILE, { force: true });
    const manifest = prepareExtension();
    launcher = await launchIde();
    const ready = await waitReady(launcher);
    cdp = await connectCdp(ready.cdpPort);
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
    await poll(() => evaluate('Boolean(window.__yunaExtSyncDebug?.save)'), Boolean, 180_000, 2000);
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

    await poll(() => evaluate('window.__yunaExtSyncDebug.save.isWriterInstalled()'), Boolean, 60_000, 1000);
    console.log('[STEP] 写出桥已装配');

    fs.writeFileSync(DOC_FILE, 'base\n');
    fs.writeFileSync(CTRL_FILE, 'ctrl-base\n');
    const openedDoc = await evaluate(`window.__yunaExtSyncDebug.save.openDocument(${JSON.stringify(DOC_FILE)})`);
    const openedCtrl = await evaluate(`window.__yunaExtSyncDebug.save.openDocument(${JSON.stringify(CTRL_FILE)})`);
    if (!openedDoc || !openedCtrl) {
      throw new Error('IDE 打开链路未装配：无法创建测试文档模型');
    }
    await sleep(2000);
    console.log('[STEP] 测试文档已在 IDE 打开');

    await activateTestExtension(manifest);
    console.log('[STEP] 测试扩展已激活');

    const saveResult = await poll(
      async () => {
        try { return JSON.parse(fs.readFileSync(RESULT_FILE, 'utf8')); } catch { return null; }
      },
      (value) => value?.documentSave != null,
      60_000,
      1000,
    );
    const documentSave = saveResult.documentSave ?? {};
    if (!documentSave.saveOk) {
      throw new Error('document.save() 未成功：写出桥未生效');
    }
    if (!documentSave.editedApplied) {
      throw new Error(`document.save() 未落盘编辑内容：${JSON.stringify(documentSave.disk ?? '')}`);
    }
    if (!documentSave.willSaveApplied) {
      throw new Error(`onWillSaveTextDocument 改写未生效：${JSON.stringify(documentSave.disk ?? '')}`);
    }
    console.log('[PASS] document.save() 落盘 + onWillSave 改写生效');

    await dispatchCtrlS();
    await poll(
      () => {
        try { return fs.readFileSync(EVENTS_FILE, 'utf8'); } catch { return ''; }
      },
      (text) => text.includes('willSave') && text.includes('ctrl-s.txt'),
      30_000,
      500,
    );
    await poll(() => fs.readFileSync(CTRL_FILE, 'utf8'), (text) => text.includes('/* onWillSave */'), 30_000, 500);
    console.log('[PASS] IDE Ctrl+S 触发 onWillSaveTextDocument 且改写落盘');

    fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ ok: true, documentSave, ctrlFile: CTRL_FILE }, null, 2));
  } finally {
    if (launcher?.pid) killTree(launcher.pid);
    fs.rmSync(READY_FILE, { force: true });
    stopWatchdog();
  }
}

main().catch(async (error) => {
  if (cdp) {
    try {
      const diag = await evaluate(`(() => ({
        href: location.href,
        mode: window.__yunaExtSyncDebug?.app?.getLayoutMode?.(),
        root: window.__yunaExtSyncDebug?.app?.getWorkspaceRoot?.(),
        busy: document.querySelector('.ref-center--editor-shell')?.getAttribute('aria-busy') ?? null,
        top: Boolean(document.querySelector('.ref-editor-split-top')),
        children: [...(document.querySelector('.ref-editor-center-split')?.children ?? [])].map((node) => node.className),
      }))()`).catch((diagError) => String(diagError));
      console.error('[DIAG-FAIL]', JSON.stringify(diag));
      console.error('[DIAG-PAGES]', JSON.stringify(cdp.allPages));
    } catch {
      // 忽略诊断失败
    }
  }
  console.error('[ext-sync-save-e2e][FAIL]', error);
  process.exitCode = 1;
});
