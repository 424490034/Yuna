/**
 * WorkspaceEdit 落盘桥：扩展的 bulkEdit 对未打开文件经 IDE 既有 fs 通道落盘。
 *
 * 官方语义锚点（1.138.0）：
 * - mainThreadBulkEdits `$tryApplyWorkspaceEdit`（L35-44）把 WorkspaceEdit 交给
 *   IBulkEditService.apply；资源文本编辑最终经 ITextFileService 写通道落盘；
 * - 37.3.3 集成层 StandaloneBulkEditService（standaloneServices L825-871）只支持
 *   「模型已存在」的 ResourceTextEdit：未打开文件直接抛错、ResourceFileEdit 不支持
 *   ——applyEdit/WorkspaceEdit 未打开文件无法落盘的根因。
 *
 * 桥接口径：替换 IBulkEditService（initialize overrides 同范式），
 * 文本编辑「模型存在 → 官方语义走模型 pushEditOperations；模型缺失 → 读盘→建模→应用→落盘→释放」；
 * 资源文件操作（create/rename/delete）映射 IDE 既有 fs 通道（与资源管理器写链路同口径）。
 */

import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import { ResourceFileEdit, ResourceTextEdit } from '@codingame/monaco-vscode-api/vscode/vs/editor/browser/services/bulkEditService';

/** IDE fs 通道依赖（由宿主装配点注入；与 useFileOperations 保存链路同一 shell 通道） */
export interface WorkspaceEditFsDeps {
  /** 读文件内容（未打开文件落盘前取原文）；读取失败返回 null */
  readFile(absPath: string): Promise<string | null>;
  /** 写文件内容（落盘）；写入失败返回 false */
  writeFile(absPath: string, content: string): Promise<boolean>;
  /** 创建文件（含父目录）；失败返回 false */
  createFile(absPath: string, content: string): Promise<boolean>;
  /** 重命名/移动文件；失败返回 false */
  renameFile(oldAbsPath: string, newAbsPath: string): Promise<boolean>;
  /** 删除文件；失败返回 false */
  deleteFile(absPath: string): Promise<boolean>;
  /** 文件是否存在（模型缺失时判定读盘路径） */
  exists(absPath: string): Promise<boolean>;
}

/** bulkEdit 应用选项（官方 IBulkEditOptions 最小面） */
interface BulkEditApplyOptions {
  /** 撤销组 id（官方语义：同一组编辑合并为一次撤销） */
  undoRedoGroupId?: unknown;
}

/** 装配的 fs 依赖（模块级单例） */
let fsDeps: WorkspaceEditFsDeps | null = null;

/** 装配 IDE fs 依赖（宿主装配点调用；幂等覆盖） */
export function installWorkspaceEditFsBridge(deps: WorkspaceEditFsDeps): void {
  fsDeps = deps;
}

/** 解除装配（测试与工作区卸载） */
export function resetWorkspaceEditFsBridge(): void {
  fsDeps = null;
}

/** 是否已装配 fs 依赖（运行态探针） */
export function isWorkspaceEditFsBridgeInstalled(): boolean {
  return fsDeps !== null;
}

/** 应用结果（官方 IBulkEditResult 最小面） */
export interface WorkspaceEditApplyResult {
  /** 汇总文案（与官方 ariaSummary 语义一致） */
  ariaSummary: string;
  /** 是否全部应用 */
  isApplied: boolean;
}

/** 应用统计（计数器） */
interface ApplyStats {
  /** 应用编辑总数 */
  totalEdits: number;
  /** 涉及文件总数 */
  totalFiles: number;
  /** 失败文件数 */
  failedFiles: number;
}

/** 内部批量编辑桥形状（官方 IBulkEditService 的本地最小面；edits 入参宽容以兼容 DTO revive 形态） */
export interface WorkspaceEditBridge {
  _serviceBrand: undefined;
  hasPreviewHandler(): boolean;
  setPreviewHandler(handler: unknown): { dispose(): void };
  apply(edits: unknown, options?: BulkEditApplyOptions): Promise<WorkspaceEditApplyResult>;
}

/** 生成批量编辑桥（官方服务形状；modelService 由官方注入） */
export function createWorkspaceEditBridge(modelService: {
  getModel(resource: URI): { pushEditOperations(edits: unknown[]): void; pushStackElement(): void } | null;
}): WorkspaceEditBridge {
  return {
    _serviceBrand: undefined,
    hasPreviewHandler: () => false,
    setPreviewHandler: () => ({ dispose: () => undefined }),
    async apply(editsIn: unknown, _options?: BulkEditApplyOptions): Promise<WorkspaceEditApplyResult> {
      // 数组直通、WorkspaceEdit 对象取 edits 数组（官方 ResourceEdit.convert 同语义的本地实现）
      const edits = Array.isArray(editsIn)
        ? (editsIn as Array<Record<string, unknown>>)
        : (((editsIn as { edits?: Array<Record<string, unknown>> }).edits ?? []) as Array<Record<string, unknown>>);
      const stats: ApplyStats = { totalEdits: 0, totalFiles: 0, failedFiles: 0 };
      for (const edit of edits) {
        if (ResourceTextEdit.is(edit)) {
          await applyResourceTextEdit(edit, modelService, fsDeps, stats);
        } else if (ResourceFileEdit.is(edit)) {
          await applyResourceFileEdit(edit, fsDeps, stats);
        }
      }
      return {
        ariaSummary: `已应用 ${stats.totalEdits} 个编辑（${stats.totalFiles} 个文件）`,
        isApplied: stats.failedFiles === 0 && stats.totalEdits > 0,
      };
    },
  };
}

/** 应用单文件的资源文本编辑（模型存在走官方编辑语义；缺失走 fs 通道落盘） */
async function applyResourceTextEdit(
  edit: { resource: URI; textEdit: { range: unknown; text: string }; versionId?: number },
  modelService: { getModel(resource: URI): { pushEditOperations(edits: unknown[]): void; pushStackElement(): void } | null },
  deps: WorkspaceEditFsDeps | null,
  stats: ApplyStats
): Promise<void> {
  // 官方语义：模型存在 → pushEditOperations（undo 栈保持一致）
  const model = modelService.getModel(edit.resource);
  if (model) {
    model.pushStackElement();
    model.pushEditOperations([{ range: edit.textEdit.range, text: edit.textEdit.text }]);
    model.pushStackElement();
    stats.totalEdits += 1;
    stats.totalFiles += 1;
    return;
  }
  // 模型缺失：未打开文件，走 IDE fs 通道（读原文 → 应用文本替换 → 写回）
  if (!deps) {
    stats.failedFiles += 1;
    return;
  }
  const absPath = edit.resource.fsPath;
  const original = await deps.readFile(absPath);
  if (original === null) {
    stats.failedFiles += 1;
    return;
  }
  const next = applyTextReplacement(original, edit.textEdit.range, edit.textEdit.text);
  if (next === null) {
    stats.failedFiles += 1;
    return;
  }
  const ok = await deps.writeFile(absPath, next);
  if (ok) {
    stats.totalEdits += 1;
    stats.totalFiles += 1;
  } else {
    stats.failedFiles += 1;
  }
}

/** 应用单条资源文件操作（create/rename/delete 映射 fs 通道） */
async function applyResourceFileEdit(
  edit: { oldResource?: URI; newResource?: URI; options?: { overwrite?: boolean; contents?: unknown } },
  deps: WorkspaceEditFsDeps | null,
  stats: ApplyStats
): Promise<void> {
  if (!deps) {
    stats.failedFiles += 1;
    return;
  }
  // 创建：newResource 存在且无 oldResource
  if (!edit.oldResource && edit.newResource) {
    const ok = await deps.createFile(edit.newResource.fsPath, '');
    countFileResult(ok, stats);
    return;
  }
  // 删除：oldResource 存在且无 newResource
  if (edit.oldResource && !edit.newResource) {
    const ok = await deps.deleteFile(edit.oldResource.fsPath);
    countFileResult(ok, stats);
    return;
  }
  // 重命名/移动：新旧同时存在
  if (edit.oldResource && edit.newResource) {
    const ok = await deps.renameFile(edit.oldResource.fsPath, edit.newResource.fsPath);
    countFileResult(ok, stats);
  }
}

/** 文件操作结果计数（成功计入文件数；失败计 failedFiles） */
function countFileResult(ok: boolean, stats: ApplyStats): void {
  if (ok) {
    stats.totalFiles += 1;
    stats.totalEdits += 1;
  } else {
    stats.failedFiles += 1;
  }
}

/** 单行偏移换算（行 1-based / 列 1-based → 缓冲偏移） */
export function offsetAt(text: string, lineNumber: number, column: number): number {
  const lines = text.split('\n');
  const clampedLine = Math.max(1, Math.min(lineNumber, lines.length));
  let offset = 0;
  for (let i = 0; i < clampedLine - 1; i += 1) {
    offset += lines[i].length + 1;
  }
  const lineText = lines[clampedLine - 1] ?? '';
  return offset + Math.max(0, Math.min(column - 1, lineText.length));
}

/** 把官方 range 编辑应用到文本缓冲（越界区间钳制；非法区间返回 null） */
export function applyTextReplacement(
  text: string,
  range: unknown,
  replacement: string
): string | null {
  const r = range as { startLineNumber?: number; startColumn?: number; endLineNumber?: number; endColumn?: number } | undefined;
  if (!r || typeof r.startLineNumber !== 'number' || typeof r.endLineNumber !== 'number') {
    return null;
  }
  const start = offsetAt(text, r.startLineNumber, r.startColumn ?? 1);
  const end = offsetAt(text, r.endLineNumber, r.endColumn ?? 1);
  if (end < start) {
    return null;
  }
  return text.slice(0, start) + replacement + text.slice(end);
}

/** 惰性桥实例（同一会话复用；modelService 首次应用时经官方定位取用） */
let bridgeSingleton: WorkspaceEditBridge | null = null;

/**
 * 生成 bulkEdit 桥的 initialize 服务覆盖。
 *
 * 集成层批量编辑服务的标识串为 `IWorkspaceEditService`（createDecorator 入参字面串），
 * 直接以字面串注入可避免在模块顶层加载集成层 ESM；
 * 服务集合初始化内部按同规则 createDecorator(serviceId) 反查，两侧一致即替换生效。
 */
const BULK_EDIT_SERVICE_OVERRIDE_KEY = 'IWorkspaceEditService';

/** 生成 bulkEdit 桥 initialize 覆盖（服务集合冻结前调用；幂等复用桥实例） */
export function createExtWorkspaceEditServiceOverride(): Record<string, unknown> {
  // 官方注入面：modelService 经 StandaloneServices 延迟定位（服务集合就绪后恒可用）
  if (!bridgeSingleton) {
    bridgeSingleton = createLazyModelAwareBridge();
  }
  return {
    [BULK_EDIT_SERVICE_OVERRIDE_KEY]: bridgeSingleton,
  };
}

/** 创建延迟取用 modelService 的桥（应用时才解析官方模型服务，规避服务未就绪期实例化） */
function createLazyModelAwareBridge(): WorkspaceEditBridge {
  /** 应用期解析的 modelService（缓存） */
  let cachedModelService: Parameters<typeof createWorkspaceEditBridge>[0] | null = null;
  /** 解析官方模型服务（失败抛出，由 apply 计失败兜底） */
  async function resolveModelService(): Promise<Parameters<typeof createWorkspaceEditBridge>[0]> {
    if (cachedModelService) {
      return cachedModelService;
    }
    const { StandaloneServices } = await import('@codingame/monaco-vscode-api');
    const { IModelService } = await import(
      '@codingame/monaco-vscode-api/vscode/vs/editor/common/services/model.service'
    );
    const service = StandaloneServices.get(IModelService) as unknown as Parameters<typeof createWorkspaceEditBridge>[0];
    cachedModelService = service;
    return service;
  }
  return {
    _serviceBrand: undefined,
    hasPreviewHandler: () => false,
    setPreviewHandler: () => ({ dispose: () => undefined }),
    async apply(editsIn: unknown, options?: BulkEditApplyOptions): Promise<WorkspaceEditApplyResult> {
      const modelService = await resolveModelService();
      // 每次应用用最新 modelService 重建内部桥（官方模型集合随会话演进）
      return createWorkspaceEditBridge(modelService).apply(editsIn, options);
    },
  };
}
