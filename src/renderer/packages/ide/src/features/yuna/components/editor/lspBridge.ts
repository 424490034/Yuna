/**
 * Monaco ↔ 主进程 LSP 桥：hover/definition 走 workspace:lsp:* RPC，诊断回填为 Monaco markers。
 * 仅在已挂载工作区时启用；RPC 不可达时静默降级（Monaco 内置 TS worker 诊断仍生效）。
 * 通道契约（workspaceRpc.ts 实测）：位置参数 (relPath, line, character)，行列均为 1 起始。
 */

import type * as Monaco from 'monaco-editor';
import { joinWorkspacePosixPath } from '../../utils/workspaceUri';
import { extractPathLinks, resolveModuleSpecifier } from './editorPathLinks';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';
import type { YunaFolder } from '../../utils/workspaceFolders';
import type { YunaShellAPI } from '../../types/yunaShell';

/** 悬浮提示响应形状（workspaceRpc workspace:lsp:hover 实测） */
type LspHoverResp = {
  ok?: boolean;
  hover?: { display?: string; documentation?: string } | null;
};

/** 跳转定义响应形状（workspaceRpc workspace:lsp:definition 实测，位置字段为 path） */
type LspDefinitionResp = {
  ok?: boolean;
  locations?: Array<{ path?: string; line?: number; character?: number }>;
};

/** 诊断响应形状（workspaceRpc workspace:lsp:diagnostics 实测，无 endLine/endColumn 字段） */
type LspDiagnosticsResp = {
  ok?: boolean;
  diagnostics?: Array<{
    line?: number;
    character?: number;
    message?: string;
    severity?: string;
  }>;
};

/** fs:listDir 响应形状（路径链接存在性探测用） */
type ListDirResp = {
  ok?: boolean;
  entries?: Array<{ name?: string; type?: string }>;
};

/** 桥接配置 */
type LspBridgeOptions = {
  /** shell 通道（invoke 用） */
  shell: YunaShellAPI;
  /** Monaco 命名空间实例 */
  monaco: typeof Monaco;
  /** 当前编辑器实例获取器 */
  getEditor: () => Monaco.editor.IStandaloneCodeEditor | null;
  /** 工作区根获取器（用于 model uri → 相对路径换算） */
  getWorkspaceRoot: () => string;
  /** 多根 folder 列表获取器（参考项目链接解析与跳转 rootKey 判定用） */
  getFolders?: () => YunaFolder[];
  /** 全量文件清单获取器（主项目 rel + 参考项目 `rootKey::rel`；链接存在性探测优先走内存清单，空清单降级 fs:listDir） */
  getFileList?: () => Promise<string[]>;
  /** 跨文件导航回调（definition/import 跳转）：按 rootKey + 相对路径 + 行号打开目标文件 tab */
  onOpenLocation?: (relPath: string, line: number, rootKey?: string) => void;
};

/** 已注册的 Disposable（防重复注册） */
let registered: Monaco.IDisposable[] = [];

/** 绝对路径 file uri → 纯文件系统绝对路径（未识别返回 null） */
function uriToAbsPath(uri: string): string | null {
  // 路径统一为 POSIX 分隔并去尾部斜杠
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  // 剥离 file:// 前缀（file:///D%3A/x 与 file:///D:/x 两种编码形态统一处理）
  const raw = uri.replace(/^file:\/\//i, '');
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // info 非法百分号编码时保留原串
  }
  // info Windows 盘符前导斜杠必须先解码再剥（Uri.parse 产物为 /D:/x，剥早了 %3A 不命中）
  if (/^\/[A-Za-z]:\//.test(decoded)) {
    decoded = decoded.slice(1);
  }
  const p = norm(decoded);
  // 仅接受盘符/根开头的绝对路径
  return /^[A-Za-z]:\//.test(p) || p.startsWith('/') ? p : null;
}

/** 文件绝对路径归属解析结果：命中 folder 的 rootKey 与 folder 内相对路径 */
type FileOwner = { rootKey: string; rel: string };

/** 多根归属解析（仅 rootKey 参数兼容旧调用；folders 未提供时按主项目根判定） */
function makeOwnerResolver(getWorkspaceRoot: () => string, getFolders?: () => YunaFolder[]) {
  return (uri: string): FileOwner | null => {
    const abs = uriToAbsPath(uri);
    if (!abs) {
      return null;
    }
    // 主项目优先判定（含未挂 folders 的单根降级路径）
    const root = getWorkspaceRoot();
    const relIn = (rootPath: string, p: string): string | null => {
      const norm = (x: string) => x.replace(/\\/g, '/').replace(/\/+$/, '');
      const r = norm(rootPath);
      if (!r) {
        return null;
      }
      const u = norm(p);
      // Windows 盘符大小写可能不一致，前缀比较忽略大小写
      if (!u.toLowerCase().startsWith(r.toLowerCase() + '/')) {
        return null;
      }
      return u.slice(r.length + 1);
    };
    const folders = getFolders?.() ?? [];
    // 参考项目最长路径前缀优先（防前缀包含误命中）
    const refs = folders
      .filter((f) => f.rootKey !== MAIN_ROOT_KEY && f.exists !== false)
      .sort((a, b) => b.absPath.length - a.absPath.length);
    for (const f of refs) {
      const rel = relIn(f.absPath, abs);
      if (rel) {
        return { rootKey: f.rootKey, rel };
      }
    }
    const mainRel = relIn(root, abs);
    if (mainRel) {
      return { rootKey: MAIN_ROOT_KEY, rel: mainRel };
    }
    return null;
  };
}

/** 注册 hover/definition provider（模块级单例，重复调用先清理旧注册） */
export function registerLspBridge(opts: LspBridgeOptions): void {
  disposeLspBridge();
  const { monaco, shell } = opts;
  // 多根归属解析器（uri/绝对路径 → rootKey + 相对路径）
  const resolveOwner = makeOwnerResolver(opts.getWorkspaceRoot, opts.getFolders);

  registered.push(
    monaco.languages.registerHoverProvider('*', {
      provideHover: async (model, position) => {
        // info hover/definition 通道后端仅按主项目 LSP 解析，参考项目文件跳过
        const owner = resolveOwner(model.uri.toString());
        if (!owner || owner.rootKey !== MAIN_ROOT_KEY) {
          return null;
        }
        const rel = owner.rel;
        try {
          // 位置参数契约：relPath, line, character（按 workspaceRpc 实测确认）
          const r = (await shell.invoke(
            'workspace:lsp:hover',
            rel,
            position.lineNumber,
            position.column
          )) as LspHoverResp;
          const hover = r?.hover ?? null;
          if (!r?.ok || !hover?.display) {
            return null;
          }
          // IMarkdownString 的必填字段仅 value，结构化对象直接满足
          const contents: Array<{ value: string }> = [
            { value: '```ts\n' + hover.display + '\n```' },
          ];
          // 文档注释非空时追加为第二段
          if (hover.documentation) {
            contents.push({ value: hover.documentation });
          }
          return { contents };
        } catch {
          return null;
        }
      },
    })
  );

  registered.push(
    monaco.languages.registerDefinitionProvider('*', {
      provideDefinition: async (model, position) => {
        // info definition 后端仅按主项目 LSP 解析，参考项目文件跳过
        const owner = resolveOwner(model.uri.toString());
        if (!owner || owner.rootKey !== MAIN_ROOT_KEY) {
          return null;
        }
        const rel = owner.rel;
        try {
          const r = (await shell.invoke(
            'workspace:lsp:definition',
            rel,
            position.lineNumber,
            position.column
          )) as LspDefinitionResp;
          if (!r?.ok || !r.locations?.length) {
            return null;
          }
          const root = opts.getWorkspaceRoot();
          const locations: Monaco.languages.Location[] = [];
          for (const loc of r.locations) {
            if (typeof loc?.path !== 'string' || !loc.path) {
              continue;
            }
            // 后端相对路径拼工作区根为绝对路径（joinWorkspacePosixPath 统一分隔符）
            const line = Math.max(1, Math.floor(loc.line ?? 1));
            const character = Math.max(1, Math.floor(loc.character ?? 1));
            locations.push({
              uri: monaco.Uri.file(joinWorkspacePosixPath(root, loc.path)),
              range: new monaco.Range(line, character, line, character),
            });
          }
          return locations.length ? locations : null;
        } catch {
          return null;
        }
      },
    })
  );

  // info Ctrl+点击路径跳转：import/require 模块说明符与引号内相对路径 → 链接检测 → EditorOpener 打开 tab
  // info 链路：registerLinkProvider → LinkDetector（Ctrl 修饰/悬停下划线/resolve） → openerService → 本文件 registerEditorOpener
  registered.push(
    monaco.languages.registerLinkProvider('*', {
      provideLinks: async (model) => {
        // 模型归属（主项目或参考项目均支持；非工作区文件不提供链接）
        const modelOwner = resolveOwner(model.uri.toString());
        if (!modelOwner) {
          return null;
        }
        const modelRel = modelOwner.rel;
        const modelDir = modelRel.includes('/') ? modelRel.slice(0, modelRel.lastIndexOf('/')) : '';
        // info 探测优先走内存全量清单（零 RPC）：主项目 rel 与参考项目 `rootKey::rel` 统一比对键
        const probeKeyOf = (rootKey: string, rel: string) =>
          rootKey === MAIN_ROOT_KEY ? rel : `${rootKey}::${rel}`;
        let fileSet: Set<string> | null = null;
        try {
          const list = (await opts.getFileList?.()) ?? [];
          if (list.length > 0) {
            fileSet = new Set(list);
          }
        } catch {
          // 清单不可用降级 fs:listDir
        }
        // 目录项缓存（清单不可用时的逐目录 RPC 降级路径；key 带 rootKey 防跨根串目录）
        const dirCache = new Map<string, Map<string, boolean>>();
        /** 探测 folder 内相对路径存在性（内存清单优先；降级 listDir 按 rootKey 枚举父目录；失败视为不存在） */
        const probe = async (rel: string): Promise<boolean> => {
          const key = probeKeyOf(modelOwner.rootKey, rel);
          if (fileSet) {
            return fileSet.has(key);
          }
          const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
          const base = rel.slice(dir.length + (dir ? 1 : 0));
          const cacheKey = `${modelOwner.rootKey}:${dir}`;
          let entries = dirCache.get(cacheKey);
          if (!entries) {
            entries = new Map();
            try {
              const r = (await shell.invoke(
                'fs:listDir',
                dir,
                modelOwner.rootKey === MAIN_ROOT_KEY ? undefined : { rootKey: modelOwner.rootKey }
              )) as ListDirResp;
              if (r?.ok && Array.isArray(r.entries)) {
                for (const e of r.entries) {
                  if (typeof e?.name === 'string') {
                    entries.set(e.name, true);
                  }
                }
              }
            } catch {
              // 探测失败按不存在处理
            }
            dirCache.set(cacheKey, entries);
          }
          return entries.has(base);
        };
        // 收集命中 → 逐个解析真实文件（未解析成功的目标不产出链接，防死链）
        const links: Monaco.languages.ILink[] = [];
        const lineCount = model.getLineCount();
        for (let ln = 1; ln <= lineCount; ln++) {
          const text = model.getLineContent(ln);
          for (const hit of extractPathLinks(text, ln)) {
            const resolved = await resolveModuleSpecifier(modelDir, hit.target, (rel) => probe('' + rel));
            if (!resolved) {
              continue;
            }
            // folder 内相对路径 → 绝对路径 file URI（EditorOpener 按 fsPath 归属换算回 rootKey + 相对路径）
            const rootAbs =
              modelOwner.rootKey === MAIN_ROOT_KEY
                ? opts.getWorkspaceRoot()
                : (opts.getFolders?.() ?? []).find((f) => f.rootKey === modelOwner.rootKey)?.absPath ?? '';
            if (!rootAbs) {
              continue;
            }
            links.push({
              range: new monaco.Range(
                hit.range.startLineNumber,
                hit.range.startColumn,
                hit.range.endLineNumber,
                hit.range.endColumn
              ),
              url: monaco.Uri.file(joinWorkspacePosixPath(rootAbs, resolved)).toString(),
              tooltip: 'Ctrl+Click 打开文件',
            });
          }
        }
        if (links.length === 0) {
          return null;
        }
        return { links };
      },
    })
  );

  // info 跨文件导航打开器：go-to-definition/import 跳转交由工作区 tab 打开，返回 true 阻止 Monaco 为未打开文件创建游离 model
  registered.push(
    monaco.editor.registerEditorOpener({
      openCodeEditor: (_source, resource, position) => {
        // info 用 fsPath（纯文件系统路径）做归属解析，规避 file URI 盘符/冒号编码差异
        const owner = resolveOwner(resource.fsPath);
        if (!owner || !opts.onOpenLocation) {
          return false;
        }
        // info IRange 用 startLineNumber，IPosition 用 lineNumber
        const line = position
          ? 'startLineNumber' in position
            ? position.startLineNumber
            : position.lineNumber
          : 1;
        // info 参考项目跳转携带 rootKey，由 openFileInTab 打开带「引用」标记的 tab
        opts.onOpenLocation(
          owner.rel,
          Math.max(1, Math.floor(line)),
          owner.rootKey === MAIN_ROOT_KEY ? undefined : owner.rootKey
        );
        return true;
      },
    })
  );
}

/** 释放全部桥接注册（组件卸载时调用） */
export function disposeLspBridge(): void {
  registered.forEach((d) => d.dispose());
  registered = [];
}

/** 清空本源诊断 markers（model 已释放时静默跳过） */
function clearIdeLspMarkers(
  editor: Monaco.editor.IStandaloneCodeEditor,
  monaco: typeof Monaco
): void {
  const model = editor.getModel();
  if (!model) {
    return;
  }
  try {
    monaco.editor.setModelMarkers(model, 'ide-lsp', []);
  } catch {
    // info model 已随编辑器销毁，忽略
  }
}

/** 刷新指定文件的主进程 LSP 诊断 markers（文件打开/内容变更后调用；失败清空本源 markers 保留内置诊断） */
export async function refreshDiagnostics(
  shell: YunaShellAPI,
  monaco: typeof Monaco,
  editor: Monaco.editor.IStandaloneCodeEditor | null,
  relPath: string
): Promise<void> {
  const fp = relPath.trim();
  if (!editor || !fp) {
    return;
  }
  // 统一 POSIX 分隔（后端按工作区相对路径匹配）
  const rel = fp.replace(/\\/g, '/').replace(/^\//, '');
  try {
    const r = (await shell.invoke('workspace:lsp:diagnostics', rel)) as LspDiagnosticsResp;
    if (!r?.ok || !r.diagnostics) {
      return;
    }
    const model = editor.getModel();
    if (!model) {
      return;
    }
    // 后端 severity 字符串 → Monaco 等级（information/未知归 Info）
    const level = (s?: string) =>
      s === 'error'
        ? monaco.MarkerSeverity.Error
        : s === 'warning'
          ? monaco.MarkerSeverity.Warning
          : monaco.MarkerSeverity.Info;
    monaco.editor.setModelMarkers(
      model,
      'ide-lsp',
      r.diagnostics
        .filter((d) => typeof d?.message === 'string' && d.message.length > 0)
        .map((d) => {
          const line = Math.max(1, Math.floor(d.line ?? 1));
          const character = Math.max(1, Math.floor(d.character ?? 1));
          return {
            message: d.message ?? '',
            severity: level(d.severity),
            startLineNumber: line,
            startColumn: character,
            endLineNumber: line,
            endColumn: character + 1,
          };
        })
    );
  } catch {
    clearIdeLspMarkers(editor, monaco);
  }
}
