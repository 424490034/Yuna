/**
 * Monaco ↔ 主进程 LSP 桥：hover/definition 走 workspace:lsp:* RPC，诊断回填为 Monaco markers。
 * 仅在已挂载工作区时启用；RPC 不可达时静默降级（Monaco 内置 TS worker 诊断仍生效）。
 * 通道契约（workspaceRpc.ts 实测）：位置参数 (relPath, line, character)，行列均为 1 起始。
 */

import type * as Monaco from 'monaco-editor';
import { joinWorkspacePosixPath } from '../../utils/workspaceUri';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../utils/workspaceFolders';
import type { YunaShellAPI } from '../../types/yunaShell';
import { normalizeDefinitionChoices, planDefinitionNavigation } from './lspDefinitionNavigation';
import type { DefinitionChoice } from './lspDefinitionNavigation';

/** 悬浮提示响应形状（workspaceRpc workspace:lsp:hover 实测） */
type LspHoverResp = {
  ok?: boolean;
  hover?: { display?: string; documentation?: string } | null;
};

/** 跳转定义响应形状（workspaceRpc workspace:lsp:definition 实测，位置字段为 path；rootKey 为归属回显） */
type LspDefinitionResp = {
  ok?: boolean;
  rootKey?: string;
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

/** 模型归属解析结果：rootKey 归属 + 相对路径 + 该根绝对路径 */
export type ModelTarget = {
  rootKey: string;
  rel: string;
  rootAbs: string;
};

/** 桥接配置 */
type LspBridgeOptions = {
  /** shell 通道（invoke 用） */
  shell: YunaShellAPI;
  /** Monaco 命名空间实例 */
  monaco: typeof Monaco;
  /** 当前编辑器实例获取器 */
  getEditor: () => Monaco.editor.IStandaloneCodeEditor | null;
  /** 主工作区根获取器（主项目 model uri → 相对路径换算兜底） */
  getWorkspaceRoot: () => string;
  /** 多根 folder 列表获取器（参考项目文件归属解析；缺省仅按主根匹配） */
  getFolders?: () => YunaFolder[];
  /** 跨文件导航回调（definition/import 跳转）：按相对路径 + 行号 + 归属 rootKey 打开目标文件 tab */
  onOpenLocation?: (relPath: string, line: number, rootKey?: string) => void;
  /** 多定义候选选择回调（Monaco peek 选择器不可用时兜底） */
  onChooseDefinition?: (choices: DefinitionChoice[]) => void;
};

/** 已注册的 Disposable（防重复注册） */
let registered: Monaco.IDisposable[] = [];

/**
 * 手写 TS 语言服务是否作为「编辑器诊断」来源。
 *
 * 现权威为扩展宿主 tslf（tsserver → 宿主 markers）：置 false 停用编辑器侧手写 LS 诊断，
 * 避免大项目上 `workspace:lsp:diagnostics` 超时与语义误报。手写 LS 仍服务于 agent
 * （`lsp_diagnostics` 工具 / 编辑后回注，见 ideChatService），本开关只影响编辑器 markers。
 */
export const HANDWRITTEN_LS_EDITOR_DIAGNOSTICS_ENABLED = false;

/** 桥接上下文（注册时保存；Ctrl+Click 直通跳转复用） */
let bridgeCtx: {
  monaco: typeof Monaco;
  shell: YunaShellAPI;
  getWorkspaceRoot: () => string;
  getFolders?: () => YunaFolder[];
  onOpenLocation?: (relPath: string, line: number, rootKey?: string) => void;
  onChooseDefinition?: (choices: DefinitionChoice[]) => void;
} | null = null;

/** 路径统一为 POSIX 分隔并去尾部斜杠 */
function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 剥离 file:// 前缀为纯文件系统路径（先解码百分号编码，再剥 Windows 盘符前多余斜杠） */
function fileUriToPath(uri: string): string {
  let raw = uri.replace(/^file:\/\//i, '');
  try {
    // info Uri.toString() 会把盘符冒号编码为 %3A（如 file:///d%3A/code/...），必须先解码再匹配盘符
    raw = decodeURIComponent(raw);
  } catch {
    // info 非法百分号编码时保留原串
  }
  if (/^\/[A-Za-z]:\//.test(raw)) {
    raw = raw.slice(1);
  }
  return raw;
}

/**
 * 按多根 folder 最长前缀匹配解析绝对路径归属。
 * 盘符大小写不一致时前缀比较忽略大小写；无 folders 或均未命中返回 null。
 */
function resolveTargetByFolders(absPath: string, folders: YunaFolder[]): ModelTarget | null {
  const p = normPath(absPath);
  // info 最长前缀优先：防参考根嵌套或路径前缀包含时误归属
  const sorted = [...folders].sort((a, b) => b.absPath.length - a.absPath.length);
  for (const folder of sorted) {
    const root = normPath(folder.absPath);
    if (!root) {
      continue;
    }
    if (p.toLowerCase().startsWith(root.toLowerCase() + '/')) {
      return { rootKey: folder.rootKey, rel: p.slice(root.length + 1), rootAbs: folder.absPath };
    }
  }
  return null;
}

/**
 * 解析模型 uri/路径的多根归属：优先 folders 前缀匹配（含参考项目），
 * 回落主根匹配（folders 未含主根条目时）。均未命中返回 null。
 */
export function resolveModelTarget(pathOrUri: string, folders: YunaFolder[], mainRoot: string): ModelTarget | null {
  const absPath = /^file:\/\//i.test(pathOrUri) ? fileUriToPath(pathOrUri) : pathOrUri;
  const byFolders = resolveTargetByFolders(absPath, folders);
  if (byFolders) {
    return byFolders;
  }
  // info 回落主根：folders 未返回主项目条目的旧数据形态
  const mainRel = relUnderRoot(absPath, mainRoot);
  return mainRel ? { rootKey: MAIN_ROOT_KEY, rel: mainRel, rootAbs: mainRoot } : null;
}

/** 绝对路径是否位于 root 内；是则返回相对路径（POSIX 分隔） */
function relUnderRoot(absPath: string, root: string): string | null {
  const r = normPath(root);
  if (!r) {
    return null;
  }
  const u = normPath(absPath);
  if (!u.toLowerCase().startsWith(r.toLowerCase() + '/')) {
    return null;
  }
  return u.slice(r.length + 1);
}

/**
 * 查询定义位置（provider 与 Ctrl+Click 直通共用核心）。
 * 按模型归属 root 发起查询（参考项目文件打其所在根），返回 Monaco Location 列表与归属信息。
 */
async function queryDefinitionLocations(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position
): Promise<Array<{ location: Monaco.languages.Location; rootKey: string; rel: string }>> {
  const ctx = bridgeCtx;
  if (!ctx) {
    return [];
  }
  const target = resolveModelTarget(
    model.uri.toString(),
    ctx.getFolders?.() ?? [],
    ctx.getWorkspaceRoot()
  );
  if (!target) {
    return [];
  }
  try {
    const r = (await ctx.shell.invoke(
      'workspace:lsp:definition',
      target.rel,
      position.lineNumber,
      position.column,
      target.rootKey
    )) as LspDefinitionResp;
    if (!r?.ok || !r.locations?.length) {
      return [];
    }
    // info 跳转目标落在查询根内（worker 相对查询根返回路径）；归属键取响应回显，缺省同域
    const rootKey = typeof r.rootKey === 'string' && r.rootKey ? r.rootKey : target.rootKey;
    const rootAbs =
      ctx.getFolders?.().find((f) => f.rootKey === rootKey)?.absPath ?? target.rootAbs;
    const locations: Array<{ location: Monaco.languages.Location; rootKey: string; rel: string }> = [];
    for (const loc of r.locations) {
      if (typeof loc?.path !== 'string' || !loc.path) {
        continue;
      }
      const line = Math.max(1, Math.floor(loc.line ?? 1));
      const character = Math.max(1, Math.floor(loc.character ?? 1));
      locations.push({
        location: {
          uri: ctx.monaco.Uri.file(joinWorkspacePosixPath(rootAbs, loc.path)),
          range: new ctx.monaco.Range(line, character, line, character),
        },
        rootKey,
        rel: loc.path.replace(/\\/g, '/'),
      });
    }
    return locations;
  } catch {
    return [];
  }
}

/** 注册 hover/definition provider（模块级单例，重复调用先清理旧注册） */
export function registerLspBridge(opts: LspBridgeOptions): void {
  disposeLspBridge();
  const { monaco, shell } = opts;
  // info 保存桥接上下文（Ctrl+Click 直通跳转复用同一查询与打开链路）
  bridgeCtx = {
    monaco,
    shell,
    getWorkspaceRoot: opts.getWorkspaceRoot,
    getFolders: opts.getFolders,
    onOpenLocation: opts.onOpenLocation,
    onChooseDefinition: opts.onChooseDefinition,
  };

  registered.push(
    monaco.languages.registerHoverProvider('*', {
      provideHover: async (model, position) => {
        const target = resolveModelTarget(
          model.uri.toString(),
          opts.getFolders?.() ?? [],
          opts.getWorkspaceRoot()
        );
        if (!target) {
          return null;
        }
        try {
          // 位置参数契约：relPath, line, character, rootKey（参考项目文件按其归属根查询）
          const r = (await shell.invoke(
            'workspace:lsp:hover',
            target.rel,
            position.lineNumber,
            position.column,
            target.rootKey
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

  // info provider selector 必须为语言级（'*' 通配在 monaco definition 链路的分层匹配中
  // info 会被内置 TS 语言 provider 压制而永不调用，导致 hover/跳转查询无响应）
  registered.push(
    monaco.languages.registerDefinitionProvider(['typescript', 'javascript'], {
      provideDefinition: async (model, position) => {
        const hits = await queryDefinitionLocations(model, position);
        return hits.length ? hits.map((h) => h.location) : null;
      },
    })
  );

  // info 跨文件导航打开器：go-to-definition/import 跳转交由工作区 tab 打开，返回 true 阻止 Monaco 为未打开文件创建游离 model
  registered.push(
    monaco.editor.registerEditorOpener({
      openCodeEditor: (_source, resource, position) => {
        // info 用 fsPath（纯文件系统路径）而非 toString()，规避 file URI 盘符/冒号编码差异
        const target = resolveModelTarget(
          resource.fsPath,
          opts.getFolders?.() ?? [],
          opts.getWorkspaceRoot()
        );
        if (!target || !opts.onOpenLocation) {
          return false;
        }
        // info IRange 用 startLineNumber，IPosition 用 lineNumber
        const line = position
          ? 'startLineNumber' in position
            ? position.startLineNumber
            : position.lineNumber
          : 1;
        opts.onOpenLocation(target.rel, Math.max(1, Math.floor(line)), target.rootKey);
        return true;
      },
    })
  );
}

/**
 * 为编辑器挂载 Ctrl+Click 定义跳转（每次编辑器实例挂载后调用）。
 * 单定义直接打开；多定义优先走 Monaco 内置 peek 选择器（现有 picker），
 * peek 不可用时回落本桥的多定义选择弹窗，仍不可用才取首个直跳；
 * 跨文件打开由 registerEditorOpener / onOpenLocation 拦截转工作区 tab。
 */
export function attachCtrlClickJump(
  editor: Monaco.editor.IStandaloneCodeEditor,
  _monaco: typeof Monaco
): Monaco.IDisposable {
  return editor.onMouseDown((e) => {
    // info 仅处理 Ctrl/ Cmd + 左键点击正文文本（6 = MouseTargetType.CONTENT_TEXT，与 monaco gotoDefinition 触发条件一致）
    if (!e.event.ctrlKey && !e.event.metaKey) {
      return;
    }
    if (e.target.type !== 6) {
      return;
    }
    const model = editor.getModel();
    const position = e.target.position;
    if (!model || !position) {
      return;
    }
    const word = model.getWordAtPosition(position);
    if (!word) {
      return;
    }
    // info 阻止 monaco 在跳转期间追加光标/选区等默认行为
    e.event.preventDefault();
    e.event.stopPropagation();
    void queryDefinitionLocations(model, position).then((hits) => {
      const plan = planDefinitionNavigation(hits);
      // info 无命中回落内置流程：provider 可能命中其他来源（如扩展宿主），不拦截
      if (plan.kind === 'none') {
        return;
      }
      const ctx = bridgeCtx;
      if (plan.kind === 'list') {
        // info 多定义：优先现有 peek 选择器（provider 已注册，结果完整列出）
        const peekAvailable = editor.getAction('editor.action.peekDefinition');
        if (peekAvailable) {
          peekAvailable.run();
          return;
        }
        // info peek 不可用（standalone 裁剪环境）：弹出候选选择，列出全部定义
        if (ctx?.onChooseDefinition) {
          const choices = normalizeDefinitionChoices(
            hits.map((hit) => ({
              rel: hit.rel,
              line: Math.max(1, Math.floor(hit.location.range.startLineNumber)),
              rootKey: hit.rootKey,
            }))
          );
          ctx.onChooseDefinition(choices);
          return;
        }
      }
      // info 单定义直接打开；多定义无选择器时兜底取首个，落点为定义起始行
      const hit = plan.kind === 'open' ? plan.hit : hits[0];
      if (!hit || !ctx?.onOpenLocation) {
        return;
      }
      ctx.onOpenLocation(hit.rel, Math.max(1, Math.floor(hit.location.range.startLineNumber)), hit.rootKey);
    });
  });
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
  relPath: string,
  rootKey?: string
): Promise<void> {
  const fp = relPath.trim();
  if (!editor || !fp) {
    return;
  }
  // info 编辑器 TS 诊断权威已切换为扩展宿主 tslf（宿主 markers）；停用手写 LS 编辑器诊断
  if (!HANDWRITTEN_LS_EDITOR_DIAGNOSTICS_ENABLED) {
    return;
  }
  // 统一 POSIX 分隔（后端按工作区相对路径匹配）
  const rel = fp.replace(/\\/g, '/').replace(/^\//, '');
  try {
    // info rootKey 非主项目时透传（诊断按参考项目归属根查询）
    const r = (await shell.invoke(
      'workspace:lsp:diagnostics',
      rel,
      rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : ''
    )) as LspDiagnosticsResp;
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
