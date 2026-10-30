/**
 * lspWorkerSource — 主进程 TypeScript Language Service worker 源码（eval 模式自包含）
 *
 * 在 worker_threads 内运行 ts.createLanguageService，提供诊断/定义/hover/符号查询。
 * 协议（与 LspService 对应）：
 *   {type:'init', appPath}
 *   {type:'req', id, op:'open'|'change'|'close', relPath, root?, content?}
 *   {type:'req', id, op:'warm', root}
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

/** tsconfig paths 映射缓存（与编译选项同源；definition 快速路径用） */
let tsConfigPaths = null;

/** 是否成功从项目 tsconfig 加载了编译选项（回落宽松默认时为 false；供诊断可信度判定） */
let tsConfigLoaded = false;

/** 项目文件列表（tsconfig include/exclude 解析结果；供脚本文件名收敛到真实工程，避免跨文件假报错） */
let tsConfigFileNames = [];

/**
 * 加载工作区 tsconfig 编译选项（真实 LSP 读项目配置语义）：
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
      // info 项目文件清单：getScriptFileNames 据此纳入真实工程文件（含跨文件依赖），避免单文件 program 假报错
      tsConfigFileNames = Array.isArray(parsed.fileNames) ? parsed.fileNames : [];
    }
  } catch {
    options = null;
  }
  // info 是否真正读到项目 tsconfig：须在回落默认选项「之前」判定（回落时工程上下文不可信，诊断需抑制）
  const configLoaded = Boolean(options);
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
  tsConfigLoaded = configLoaded;
  // info paths 映射与编译选项同源缓存（definition 快速路径解析别名）
  tsConfigPaths = (options && options.paths) || null;
  tsConfigOptions = options;
  tsConfigRoot = root;
  return options;
}

// info ─── definition 快速路径（与 importModuleResolve.ts 同语义镜像；eval 模式无法共享模块）───
// info 背景：LS 首查需同步构建整个 program（大项目数十秒 → 触发 30s 超时自愈杀 worker，
// Ctrl+点击永远无响应）。说明符位置改走纯语法解析 + 文件探测，毫秒级返回，不触碰 program。

/** 说明符候选扩展名与目录索引（与 importModuleResolve.ts SPEC_EXTS/SPEC_INDEXES 镜像） */
var SPEC_EXTS_FAST = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.scss', '.less'];
var SPEC_INDEXES_FAST = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/**
 * 判定光标（0 起始线性偏移）是否命中 import/export-from/动态 import/require 的
 * 模块说明符字符串，或 import 语句内的绑定名（默认/具名/命名空间，含 as 别名两侧）；
 * 命中返回说明符文本，未命中返回 null
 * （与 importModuleResolve.ts extractModuleSpecifierAt / importedBindingSpecifierAt 同语义镜像）
 */
function importSpecifierAt(content, line1, char1) {
  var lines = content.split('\n');
  var li = (line1 || 1) - 1;
  if (li < 0 || li >= lines.length) return null;
  var offset = 0;
  for (var i = 0; i < li; i++) offset += lines[i].length + 1;
  offset += (char1 || 1) - 1;
  var sf = ts.createSourceFile('query.ts', content, ts.ScriptTarget.ESNext, true);
  var found = null;
  function hitStr(node) {
    return offset >= node.getStart(sf) && offset <= node.getEnd();
  }
  function hitName(node) {
    return node ? offset >= node.getStart(sf) && offset <= node.getEnd() : false;
  }
  function walk(node) {
    if (found !== null) return;
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      // 点击说明符字符串（含引号）→ 直接跳目标文件
      if (hitStr(node.moduleSpecifier)) {
        found = node.moduleSpecifier.text;
        return;
      }
      // 点击 import 绑定名（默认/具名/命名空间/别名）→ 解析其说明符跳目标文件
      var clause = node.importClause;
      if (clause) {
        if (hitName(clause.name)) {
          found = node.moduleSpecifier.text;
          return;
        }
        var bindings = clause.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (var bi = 0; bi < bindings.elements.length; bi++) {
            var el = bindings.elements[bi];
            if (hitName(el.propertyName) || hitName(el.name)) {
              found = node.moduleSpecifier.text;
              return;
            }
          }
        } else if (bindings && ts.isNamespaceImport(bindings) && hitName(bindings.name)) {
          found = node.moduleSpecifier.text;
          return;
        }
      }
      return;
    }
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      hitStr(node.moduleSpecifier)
    ) {
      found = node.moduleSpecifier.text;
      return;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      hitStr(node.arguments[0])
    ) {
      found = node.arguments[0].text;
      return;
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      hitStr(node.arguments[0])
    ) {
      found = node.arguments[0].text;
      return;
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  return found;
}

/**
 * 说明符 → 工作区相对路径（仅工作区内文件；裸包名/越界/不存在返回 null）
 * （与 importModuleResolve.ts resolveModuleSpecifier 同语义镜像；paths 传 tsconfig paths）
 */
function resolveSpecifierFast(spec, fromAbs, root, paths, existsFn) {
  var isRelative = spec.indexOf('./') === 0 || spec.indexOf('../') === 0;
  var isAbsoluteFs = path.isAbsolute(spec);
  var matchedPrefix = null;
  var pathKeys = Object.keys(paths || {});
  for (var pi = 0; pi < pathKeys.length; pi++) {
    var pattern = pathKeys[pi];
    var star = pattern.indexOf('/*');
    if (star >= 0 ? spec.indexOf(pattern.slice(0, star + 1)) === 0 : spec === pattern) {
      matchedPrefix = pattern;
      break;
    }
  }
  if (!isRelative && !isAbsoluteFs && !matchedPrefix) return null;

  function tryTarget(absPath) {
    var normalized = path.normalize(absPath);
    var rel = path.relative(root, normalized);
    if (!rel || rel.indexOf('..') === 0) return null;
    var candidates = [normalized];
    for (var ei = 0; ei < SPEC_EXTS_FAST.length; ei++) candidates.push(normalized + SPEC_EXTS_FAST[ei]);
    for (var ii = 0; ii < SPEC_INDEXES_FAST.length; ii++) candidates.push(normalized + SPEC_INDEXES_FAST[ii]);
    for (var ci = 0; ci < candidates.length; ci++) {
      if (existsFn(candidates[ci])) {
        return path.relative(root, candidates[ci]).split(path.sep).join('/');
      }
    }
    return null;
  }

  if (isRelative || isAbsoluteFs) {
    var base = isAbsoluteFs ? spec : path.resolve(path.dirname(fromAbs), spec);
    return tryTarget(base);
  }

  var keys = Object.keys(paths || {});
  for (var ki = 0; ki < keys.length; ki++) {
    var pat = keys[ki];
    var starIdx = pat.indexOf('/*');
    var prefixes = paths[pat] || [];
    for (var fi = 0; fi < prefixes.length; fi++) {
      var targetBase =
        starIdx >= 0 ? prefixes[fi].replace(/\*$/, '') + spec.slice(pat.slice(0, starIdx).length + 1) : prefixes[fi];
      var hitRel = tryTarget(path.resolve(root, targetBase));
      if (hitRel) return hitRel;
    }
  }
  return null;
}

/** 路径是否存在且为文件（目录不算：existsSync 对目录返回 true，会让目录导入误命中目录本身而非 index） */
function isFileSync(p) {
  try {
    return fs.statSync(p).isFile();
  } catch (e) {
    return false;
  }
}

/** definition 快速路径主入口：命中说明符且解析成功返回 {path,line,character}，否则 null */
function definitionFastPath(root, abs, content, line1, char1) {
  var spec = importSpecifierAt(content, line1, char1);
  if (!spec) return null;
  var relTarget = resolveSpecifierFast(spec, abs, root, tsConfigPaths, isFileSync);
  if (!relTarget) return null;
  // info 说明符跳转落点定为目标文件首行（import 路径跳文件语义，与 VS Code 默认行为一致）
  return { path: relTarget, line: 1, character: 1 };
}

/** LanguageService 单例（懒创建；root 变化时重建） */
let languageService = null;
let lsRoot = null;

/** 全局版本序列（任一文件内容变化时递增；驱动 per-file version 前进） */
let versionSeq = 1;

/** 未快照文件的固定版本回落值（与 lspVersionCore.ts UNSNAPSHOT_VERSION 保持语义同步） */
var UNSNAPSHOT_VERSION_FALLBACK = '1';

/**
 * 计算写入快照时的版本号（与 lspVersionCore.ts nextSnapshotVersion 保持语义同步，改动需同步）：
 * 内容未变（字符串恒等）复用旧 version；内容变化或新文件取递增后的序列值
 */
function nextSnapshotVersionSync(prevEntry, newContent, currentSeq) {
  if (prevEntry && prevEntry.content === newContent) {
    return { version: prevEntry.version, seq: currentSeq };
  }
  return { version: currentSeq + 1, seq: currentSeq + 1 };
}

/** LanguageServiceHost 实现（磁盘 + 内存快照混合） */
function createHost(root) {
  return {
    getScriptFileNames() {
      // info 项目文件（tsconfig include/exclude 结果）∪ 内存快照：纳入真实工程才不误报 TS2307 等跨文件错误；
      // info 上限钳制防超大工程首次构建 program 过慢（超出部分仍可经磁盘按需读取解析）
      const files = new Set();
      for (const name of tsConfigFileNames) {
        files.add(path.normalize(name));
      }
      for (const rel of snapshots.keys()) {
        files.add(path.resolve(root, rel));
      }
      return [...files].slice(0, 5000);
    },
    // info per-file version：返回该文件自己的版本（快照命中取条目 version；未快照文件回落固定值——
    // info 磁盘 mtime 失效检测已在查询前刷新内容，内容变了 putSnapshot 自然推进该文件 version）
    getScriptVersion(fileName) {
      const rel = toRel(root, fileName);
      if (rel && snapshots.has(rel)) {
        return String(snapshots.get(rel).version);
      }
      return UNSNAPSHOT_VERSION_FALLBACK;
    },
    getScriptSnapshot(fileName) {
      const rel = toRel(root, fileName);
      if (rel && snapshots.has(rel)) {
        const entry = snapshots.get(rel);
        // info 快照携带条目自己的 version：任一文件变更只失效其自身，其余文件增量复用
        return ts.ScriptSnapshot.fromString(entry.content);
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
      // info 契约：返回目录下匹配 extensions 的文件相对路径；忽略过滤会让 TS 读到非源文件而误报
      try {
        return ts.sys.readDirectory(dir, extensions, excludes, includes, depth);
      } catch {
        return [];
      }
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

/** TextSpan 起点取值（兼容 {start} 属性与 start() 方法两种形态） */
function spanStart(span) {
  if (!span) return 0;
  return typeof span.start === 'function' ? span.start() : span.start;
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

/** 记录快照（附当前磁盘 mtime 供查询前失效检测；内容未变复用旧 version，实现增量更新） */
function putSnapshot(rel, content) {
  let mtimeMs = null;
  try {
    if (workspaceRoot && fs.existsSync(path.resolve(workspaceRoot, rel))) {
      mtimeMs = fs.statSync(path.resolve(workspaceRoot, rel)).mtimeMs;
    }
  } catch {
    mtimeMs = null;
  }
  // info per-file version：内容未变复用旧 version，仅内容变化/新文件推进序列
  const prevEntry = snapshots.get(rel) || null;
  const advance = nextSnapshotVersionSync(prevEntry, content, versionSeq);
  versionSeq = advance.seq;
  snapshots.set(rel, { content, version: advance.version, mtimeMs });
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

    // info 预热：先立即应答握手成功，再在 worker 内后台构建 program（与语言服务常驻进程语义一致：
    // info 重活不占握手往返，主进程队列即刻空闲，交互请求在 program 就绪后毫秒级返回）；
    // info 构建失败静默（首查懒加载兜底），不向主进程回报错误
    if (op === 'warm') {
      try {
        loadCompilerOptions(root);
        getService(root);
      } catch (e) {
        // info 握手阶段（tsconfig 解析/LS 建立）失败仍以 error 应答，由主进程退避静默处理
        parentPort.postMessage({ type: 'error', id, message: (e && e.message) || String(e) });
        return;
      }
      // info 先应答：warm 请求不占主进程串行队列等待窗口（避免长构建被误判超时）
      parentPort.postMessage({ type: 'result', id, ok: true });
      // info 后台预构建 program：worker 单线程同步构建期间无法处理消息，但主进程侧队列空闲，
      // info 交互请求会在构建完成后立刻被处理——此时 program 已就绪，首查即增量查询
      try {
        setImmediate(() => {
          try {
            const program = languageService && lsRoot === root ? languageService.getProgram() : null;
            if (program) {
              // info 触发全量检查状态就绪（TS 惰性求值：取 program 后首查仍可能构建，主动落地一次）
              program.getGlobalDiagnostics();
            }
          } catch {
            // info 预构建失败静默：留给首查懒加载兜底
          }
        });
      } catch {
        // info setImmediate 调度异常不影响握手结果
      }
      return;
    }

    const service = getService(root);
    const abs = path.resolve(root, msg.relPath);
    const rel = msg.relPath;

    // info 查询前确保目标文档有快照（无则从磁盘载入；有则 mtime 失效检测——
    // info 外部编辑/git 操作改盘后旧快照会产出陈旧诊断与跳转，每次读盘强一致）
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
        // info 工程上下文随诊断一并上报：主进程据此判定诊断是否可信（不满足则抑制回注）
        context: {
          workspaceOpen: Boolean(workspaceRoot),
          configLoaded: tsConfigLoaded,
          documentSynced: Boolean(snapEntry),
        },
      });
      return;
    }

    if (op === 'definition' || op === 'hover') {
      const position = toOffset(content, (msg.line || 1) - 1, (msg.character || 1) - 1);
      if (op === 'definition') {
        // info 快速路径：光标命中模块说明符时纯语法解析直接返回，不触碰 program 构建
        // info（大项目 LS 首查数十秒必触发超时自愈，快速路径让 import 跳转毫秒级可用）
        const fast = definitionFastPath(root, abs, content, msg.line || 1, msg.character || 1);
        if (fast) {
          parentPort.postMessage({ type: 'result', id, locations: [fast] });
          return;
        }
        const found = service.getDefinitionAtPosition(abs, position) || [];
        parentPort.postMessage({
          type: 'result',
          id,
          locations: found.map((loc) => {
            const doc = readDocFor(loc.fileName);
            const pre = doc.slice(0, spanStart(loc.textSpan));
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
          const pre = doc.slice(0, spanStart(loc.textSpan));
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

    if (op === 'documentSymbol') {
      const tree = service.getNavigationTree(abs);
      const items = [];
      const walk = (node, container) => {
        if (node.name && node.name.text) {
          const doc = content;
          const pre = doc.slice(0, node.name && node.name.textSpan ? spanStart(node.name.textSpan) : 0);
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
          const pre = doc.slice(0, spanStart(it.textSpan));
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
