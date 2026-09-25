/**
 * Monaco ↔ 主进程 LSP 桥：hover/definition 走 workspace:lsp:* RPC，诊断回填为 Monaco markers。
 * 仅在已挂载工作区时启用；RPC 不可达时静默降级（Monaco 内置 TS worker 诊断仍生效）。
 * 通道契约（workspaceRpc.ts 实测）：位置参数 (relPath, line, character)，行列均为 1 起始。
 */

import type * as Monaco from 'monaco-editor';
import { joinWorkspacePosixPath } from '../../utils/workspaceUri';
import { extractPathLinks, resolveModuleSpecifier } from './editorPathLinks';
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
  /** 跨文件导航回调（definition/import 跳转）：按相对路径 + 行号打开目标文件 tab */
  onOpenLocation?: (relPath: string, line: number) => void;
};

/** 已注册的 Disposable（防重复注册） */
let registered: Monaco.IDisposable[] = [];

/** 绝对路径 file uri → 工作区相对路径（未挂工作区或不在工作区内返回 null） */
function toRelPath(uri: string, root: string): string | null {
  // 路径统一为 POSIX 分隔并去尾部斜杠
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  // 剥离 file:// 前缀，并去除 Windows 盘符前的多余斜杠（file:///D:/x → D:/x）
  let raw = uri.replace(/^file:\/\//i, '');
  if (/^\/[A-Za-z]:\//.test(raw)) {
    raw = raw.slice(1);
  }
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // info 非法百分号编码时保留原串
  }
  const r = norm(root);
  if (!r) {
    return null;
  }
  const u = norm(decoded);
  // Windows 盘符大小写可能不一致，前缀比较忽略大小写
  if (!u.toLowerCase().startsWith(r.toLowerCase() + '/')) {
    return null;
  }
  return u.slice(r.length + 1);
}

/** 注册 hover/definition provider（模块级单例，重复调用先清理旧注册） */
export function registerLspBridge(opts: LspBridgeOptions): void {
  disposeLspBridge();
  const { monaco, shell } = opts;

  registered.push(
    monaco.languages.registerHoverProvider('*', {
      provideHover: async (model, position) => {
        const rel = toRelPath(model.uri.toString(), opts.getWorkspaceRoot());
        if (!rel) {
          return null;
        }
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
        const rel = toRelPath(model.uri.toString(), opts.getWorkspaceRoot());
        if (!rel) {
          return null;
        }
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
        // 模型相对路径（当前文件目录为解析基准；非工作区文件不提供链接）
        const modelRel = toRelPath(model.uri.toString(), opts.getWorkspaceRoot());
        if (!modelRel) {
          return null;
        }
        const modelDir = modelRel.includes('/') ? modelRel.slice(0, modelRel.lastIndexOf('/')) : '';
        // 目录项缓存（同目录多次探测共享一次 RPC）
        const dirCache = new Map<string, Map<string, boolean>>();
        /** 探测工作区相对路径存在性（listDir 枚举父目录；失败视为不存在） */
        const probe = async (rel: string): Promise<boolean> => {
          const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
          const base = rel.slice(dir.length + (dir ? 1 : 0));
          let entries = dirCache.get(dir);
          if (!entries) {
            entries = new Map();
            try {
              const r = (await shell.invoke('fs:listDir', dir)) as ListDirResp;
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
            dirCache.set(dir, entries);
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
            // 工作区相对路径 → file URI（EditorOpener 按 fsPath 换算回相对路径打开 tab）
            links.push({
              range: new monaco.Range(
                hit.range.startLineNumber,
                hit.range.startColumn,
                hit.range.endLineNumber,
                hit.range.endColumn
              ),
              url: monaco.Uri.file(joinWorkspacePosixPath(opts.getWorkspaceRoot(), resolved)).toString(),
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
        // info 用 fsPath（纯文件系统路径）而非 toString()，规避 file URI 盘符/冒号编码差异
        const rel = toRelPath(resource.fsPath, opts.getWorkspaceRoot());
        if (!rel || !opts.onOpenLocation) {
          return false;
        }
        // info IRange 用 startLineNumber，IPosition 用 lineNumber
        const line = position
          ? 'startLineNumber' in position
            ? position.startLineNumber
            : position.lineNumber
          : 1;
        opts.onOpenLocation(rel, Math.max(1, Math.floor(line)));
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
