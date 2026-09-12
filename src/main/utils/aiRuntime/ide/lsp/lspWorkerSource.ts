/**
 * lspWorkerSource — 主进程 TypeScript Language Service worker 源码（eval 模式自包含）
 *
 * 在 worker_threads 内运行 ts.createLanguageService，提供诊断/定义/hover/符号查询。
 * 协议（与 LspService 对应）：
 *   {type:'init', appPath}
 *   {type:'req', id, op:'open'|'change'|'close', relPath, root?, content?}
 *   {type:'req', id, op:'diagnostics'|'definition'|'hover'|'symbols', relPath?, root?, content?, line?, character?, query?, limit?}
 *   → {type:'result', id, ...payload} | {type:'error', id, message}
 */

// info worker 内源码（eval 执行，不能 import；经主进程注入的 typescript 入口绝对路径加载）
export const lspWorkerSource = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

/** 主进程预解析的 typescript 包入口绝对路径（workerData 注入；规避 pnpm 符号链接解析问题） */
const tsMainPath = workerData && workerData.tsMainPath;
if (!tsMainPath) {
  throw new Error('lsp worker missing tsMainPath');
}
// info 以 typescript 入口文件为 require 基准（TS 内部 package.json 探测以此为锚不落空）
const requireFromTs = createRequire(tsMainPath);
const ts = requireFromTs(tsMainPath);

/** 工作区根（打开文件时锁定；多根以 last-win 处理，一期单工作区） */
let workspaceRoot = null;

/** 文档快照：relPath → {content, version}（打开/变更由主进程推送，读取回落磁盘） */
const snapshots = new Map();

/** LanguageService 单例（懒创建；root 变化时重建） */
let languageService = null;
let lsRoot = null;

/** 文件版本号（内容变化时递增，驱动 TS 增量编译） */
let versionSeq = 1;

/** LanguageServiceHost 实现（磁盘 + 内存快照混合） */
function createHost(root) {
  return {
    getScriptFileNames() {
      // info 仅返回内存快照文件（项目级扫描代价高，一期按需分析）
      return [...snapshots.keys()].map((rel) => path.resolve(root, rel));
    },
    getScriptVersion(fileName) {
      return String(versionSeq);
    },
    getScriptSnapshot(fileName) {
      const rel = toRel(root, fileName);
      if (rel && snapshots.has(rel)) {
        return ts.ScriptSnapshot.fromString(snapshots.get(rel).content);
      }
      if (fs.existsSync(fileName)) {
        return ts.ScriptSnapshot.fromString(fs.readFileSync(fileName, 'utf-8'));
      }
      return undefined;
    },
    getCurrentDirectory() {
      return root;
    },
    getCompilationSettings() {
      return {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.NodeJs,
        allowNonTsExtensions: true,
        jsx: ts.JsxEmit.ReactJSX,
        strict: false,
        allowJs: true,
        esModuleInterop: true,
        skipLibCheck: true,
        noEmit: true,
      };
    },
    getDefaultLibFileName(options) {
      return ts.getDefaultLibFilePath(options);
    },
    fileExists(fileName) {
      if (fileName.includes('node_modules/typescript/lib')) return true;
      return fs.existsSync(fileName);
    },
    readFile(fileName) {
      // info TS 契约：文件不存在时返回 undefined 而非抛错（探测型读取常见）
      try {
        return fs.readFileSync(fileName, 'utf-8');
      } catch {
        return undefined;
      }
    },
    readDirectory(dir, extensions, excludes, includes, depth) {
      return fs.readdirSync(dir, { withFileTypes: false });
    },
    directoryExists(dir) {
      return fs.existsSync(dir);
    },
    getDirectories(dir) {
      try {
        return fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name);
      } catch {
        return [];
      }
    },
  };
}

/** 绝对路径转工作区相对路径（越界返回 null） */
function toRel(root, abs) {
  const norm = path.normalize(abs);
  const rel = path.relative(root, norm);
  if (!rel || rel.startsWith('..')) return null;
  return rel.split(path.sep).join('/');
}

/** 获取或重建 LanguageService（root 变化时重建） */
function getService(root) {
  if (languageService && lsRoot === root) {
    return languageService;
  }
  lsRoot = root;
  const host = createHost(root);
  languageService = ts.createLanguageService(host, ts.createDocumentRegistry());
  return languageService;
}

/** 行/列偏移 → 线性位置 */
function toOffset(content, line, character) {
  const lines = content.split('\n');
  let offset = 0;
  for (let i = 0; i < line && i < lines.length; i++) {
    offset += lines[i].length + 1;
  }
  return offset + character;
}

/** TS 诊断分类 → 严重级别字符串 */
function severityOf(cat) {
  if (cat === ts.DiagnosticCategory.Error) return 'error';
  if (cat === ts.DiagnosticCategory.Warning) return 'warning';
  return 'information';
}

/** 规范化诊断输出（位置从 offset 换算回行/列） */
function normalizeDiagnostics(fileName, diags, content) {
  return diags.map((d) => {
    const start = d.getStart ? d.getStart() : d.start;
    const pre = content ? content.slice(0, start) : '';
    const lines = pre.split('\n');
    return {
      line: lines.length,
      character: (lines[lines.length - 1] || '').length + 1,
      message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
      severity: severityOf(d.category),
      code: d.code,
    };
  });
}

/** 消息处理主入口 */
parentPort.on('message', (msg) => {
  if (!msg || msg.type !== 'req') return;
  const { id, op } = msg;
  try {
    // info 任意操作均可携带 root（worker 重启后首查询即能锁定工作区）
    if (msg.root) {
      workspaceRoot = msg.root;
    }
    if (op === 'open' || op === 'change' || op === 'close') {
      if (op === 'close') {
        snapshots.delete(msg.relPath);
      } else {
        const content =
          typeof msg.content === 'string'
            ? msg.content
            : fs.readFileSync(path.resolve(workspaceRoot, msg.relPath), 'utf-8');
        snapshots.set(msg.relPath, { content, version: ++versionSeq });
      }
      parentPort.postMessage({ type: 'result', id, ok: true });
      return;
    }

    if (!workspaceRoot) {
      parentPort.postMessage({ type: 'error', id, message: 'no-workspace-open' });
      return;
    }
    const root = workspaceRoot;
    const service = getService(root);
    const abs = path.resolve(root, msg.relPath);
    const rel = msg.relPath;

    // info 查询前确保目标文档有快照（无则从磁盘载入）
    if (!snapshots.has(rel) && fs.existsSync(abs)) {
      const content = fs.readFileSync(abs, 'utf-8');
      snapshots.set(rel, { content, version: ++versionSeq });
    }
    const snapEntry = snapshots.get(rel);
    const content = snapEntry ? snapEntry.content : '';

    if (op === 'diagnostics') {
      const syntactic = service.getSyntacticDiagnostics(abs);
      const semantic = service.getSemanticDiagnostics(abs);
      parentPort.postMessage({
        type: 'result',
        id,
        diagnostics: normalizeDiagnostics(abs, [...syntactic, ...semantic], content),
      });
      return;
    }

    if (op === 'definition' || op === 'hover') {
      const position = toOffset(content, (msg.line || 1) - 1, (msg.character || 1) - 1);
      if (op === 'definition') {
        const found = service.getDefinitionAtPosition(abs, position) || [];
        parentPort.postMessage({
          type: 'result',
          id,
          locations: found.map((loc) => {
            const doc = snapshots.get(toRel(root, loc.fileName) || '')?.content || '';
            const pre = doc.slice(0, loc.textSpan.start());
            const lines = pre.split('\n');
            return {
              path: toRel(root, loc.fileName) || loc.fileName,
              line: lines.length,
              character: (lines[lines.length - 1] || '').length + 1,
            };
          }),
        });
        return;
      }
      const quick = service.getQuickInfoAtPosition(abs, position);
      parentPort.postMessage({
        type: 'result',
        id,
        hover: quick
          ? {
              line: msg.line,
              character: msg.character,
              display: ts.displayPartsToString(quick.displayParts),
              documentation: ts.displayPartsToString(quick.documentation || []),
            }
          : null,
      });
      return;
    }

    // info 引用/实现查询（与 definition 同形：位置参数 → locations 映射）
    if (op === 'references' || op === 'implementation') {
      const position = toOffset(content, (msg.line || 1) - 1, (msg.character || 1) - 1);
      const found =
        op === 'references'
          ? service.getReferencesAtPosition(abs, position) || []
          : service.getImplementationAtPosition(abs, position) || [];
      parentPort.postMessage({
        type: 'result',
        id,
        locations: found.map((loc) => {
          const doc = snapshots.get(toRel(root, loc.fileName) || '')?.content || '';
          const pre = doc.slice(0, loc.textSpan.start());
          const lines = pre.split('\n');
          return {
            path: toRel(root, loc.fileName) || loc.fileName,
            line: lines.length,
            character: (lines[lines.length - 1] || '').length + 1,
          };
        }),
      });
      return;
    }

    if (op === 'symbols') {
      const items = service.getNavigateToItems(msg.query || '', Math.min(msg.limit || 60, 200)) || [];
      parentPort.postMessage({
        type: 'result',
        id,
        items: items.map((it) => {
          const doc =
            snapshots.get(toRel(root, it.fileName) || '')?.content ||
            (fs.existsSync(it.fileName) ? fs.readFileSync(it.fileName, 'utf-8') : '');
          const pre = doc.slice(0, it.textSpan.start());
          const lines = pre.split('\n');
          return {
            name: it.name,
            path: toRel(root, it.fileName) || it.fileName,
            line: lines.length,
            kind: it.kind,
          };
        }),
      });
      return;
    }

    parentPort.postMessage({ type: 'error', id, message: 'unknown-op:' + op });
  } catch (err) {
    parentPort.postMessage({
      type: 'error',
      id,
      message: err && err.message ? err.message : String(err),
    });
  }
});
`;
