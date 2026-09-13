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

/** 文档快照：relPath → {content, version, mtimeMs}（打开/变更由主进程推送，读取回落磁盘） */
const snapshots = new Map();

/** tsconfig 编译选项缓存（per-root；首次查询时从项目 tsconfig 注入，失败回落宽松默认） */
let tsConfigOptions = null;
let tsConfigRoot = null;

/**
 * 加载工作区 tsconfig 编译选项（对齐 Async 真实 LSP 读项目配置语义）：
 * paths/strict/target 等随项目走，避免硬编码选项误报（如 @/_ 别名）漏报（strict）
 */
function loadCompilerOptions(root) {
  if (tsConfigRoot === root && tsConfigOptions) {
    return tsConfigOptions;
  }
  let options = null;
  try {
    const configPath = path.join(root, 'tsconfig.json');
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    if (!config.error) {
      const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
      options = parsed.options;
    }
  } catch {
    options = null;
  }
  if (!options) {
    options = {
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
  }
  tsConfigOptions = options;
  tsConfigRoot = root;
  return options;
}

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
      return loadCompilerOptions(root);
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

/** 记录快照（附当前磁盘 mtime，供查询前失效检测） */
function putSnapshot(rel, content) {
  let mtimeMs = null;
  try {
    if (workspaceRoot && fs.existsSync(path.resolve(workspaceRoot, rel))) {
      mtimeMs = fs.statSync(path.resolve(workspaceRoot, rel)).mtimeMs;
    }
  } catch {
    mtimeMs = null;
  }
  snapshots.set(rel, { content, version: ++versionSeq, mtimeMs });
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
        putSnapshot(msg.relPath, content);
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

    // info 查询前确保目标文档有快照（无则从磁盘载入；有则 mtime 失效检测——
    // info 外部编辑/git 操作改盘后旧快照会产出陈旧诊断与跳转，对齐 Async 每次读盘强一致）
    let snapEntry = snapshots.get(rel);
    if (fs.existsSync(abs)) {
      const diskMtime = fs.statSync(abs).mtimeMs;
      if (!snapEntry) {
        putSnapshot(rel, fs.readFileSync(abs, 'utf-8'));
        snapEntry = snapshots.get(rel);
      } else if (snapEntry.mtimeMs !== null && snapEntry.mtimeMs !== diskMtime) {
        putSnapshot(rel, fs.readFileSync(abs, 'utf-8'));
        snapEntry = snapshots.get(rel);
      }
    }
    const content = snapEntry ? snapEntry.content : '';

    // info 位置换算用文档内容：快照优先，未快照文件回落磁盘读取（node_modules 内 .d.ts 等无快照场景，
    // info 缺兜底会让 definition/references 行号恒为 1:1）
    function readDocFor(fileName) {
      const rel2 = toRel(root, fileName) || '';
      if (snapshots.has(rel2)) {
        return snapshots.get(rel2).content;
      }
      try {
        return fs.readFileSync(fileName, 'utf-8');
      } catch {
        return '';
      }
    }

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
            const doc = readDocFor(loc.fileName);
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
          const doc = readDocFor(loc.fileName);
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

    // info 文件内符号（对齐 Async documentSymbol：navigation tree 遍历，name/line/kind/container）
    if (op === 'documentSymbol') {
      const tree = service.getNavigationTree(abs);
      const items = [];
      const walk = (node, container) => {
        if (node.name && node.name.text) {
          const doc = content;
          const pre = doc.slice(0, node.name.textSpan ? node.name.textSpan.start() : 0);
          const lines = pre.split('\n');
          items.push({
            name: node.name.text,
            path: rel,
            line: lines.length,
            kind: String(node.kind || ''),
            ...(container ? { container } : {}),
          });
        }
        (node.childItems || []).forEach((child) =>
          walk(child, node.name && node.name.text ? node.name.text : container),
        );
      };
      walk(tree, '');
      parentPort.postMessage({
        type: 'result',
        id,
        items: items.slice(0, Math.min(msg.limit || 60, 200)),
      });
      return;
    }

    if (op === 'symbols') {
      const items = service.getNavigateToItems(msg.query || '', Math.min(msg.limit || 60, 200)) || [];
      parentPort.postMessage({
        type: 'result',
        id,
        items: items.map((it) => {
          const doc = readDocFor(it.fileName);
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
