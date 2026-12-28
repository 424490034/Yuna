import type { LogicFuncProps } from '../../router';
import {
  readSnapshot,
  asString,
  type IdeWorkspaceRpcReq,
  type IdeWorkspaceRpcResp,
  type WorkspaceActionHandler,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { clearWorkspaceSnapshotStore } from './workspaceSnapshot';
import { clearSymbolIndexStore } from './workspaceSymbolSearchCore';
import {
  readIdeRootForWindow,
  readWindowRootEntryForCaller,
  buildFoldersForWindowEntry,
} from './workspaceWindowRoots';
import { buildCurrentFolders } from './workspaceSnapshot';
import { mountHandlers } from './workspaceMountRpc';
import { referenceAddHandlers } from './workspaceReferenceAddRpc';
import { referenceHandlers } from './workspaceReferenceRpc';
import { untitledHandlers } from './workspaceUntitledRpc';
import { untitledSaveHandlers } from './workspaceUntitledSaveRpc';
import { windowTargetHandlers } from './workspaceWindowTargetRpc';
import { recentsHandlers } from './workspaceRecentsRpc';
import { searchHandlers } from './workspaceSearchRpc';
import { fsReadHandlers } from './workspaceFsReadRpc';
import { fsTextHandlers } from './workspaceFsTextRpc';
import { mediaHandlers } from './workspaceMediaRpc';
import { fsWriteHandlers } from './workspaceFsWriteRpc';
import { entryHandlers } from './workspaceEntryRpc';
import { importHandlers } from './workspaceImportRpc';
import { assetsHandlers } from './workspaceAssetsRpc';
import { lspHandlers } from './workspaceLspRpc';
import { shellHandlers } from './workspaceShellRpc';
import { miscHandlers } from './workspaceMiscRpc';
import { dshWorkspaceHandlers } from './dshWorkspaceRpc';
import { clearDshWorkspaceRegistry } from './dshWorkspaceRegistry';
// info 错误日志：入口段/handler 顶层异常落完整堆栈，避免渲染层只见无线索的「服务器错误」
import { errorLogger } from '../../../logger';
import { redactSensitiveInfo } from '../../../ai/errors';

/** 读取当前工作区根与身份键（re-export 供 chatRpc 等兄弟服务兼容；新代码直接从 workspaceSnapshot 导入） */
export {
  readIdeWorkspaceRoot,
  readIdeWorkspaceIdentity,
} from './workspaceSnapshot';

/** 按调用窗口读取工作区根（re-export 供插件等无窗口句柄的服务按窗口解析项目根） */
export { readIdeRootForWindow } from './workspaceWindowRoots';

/** RPC 请求/响应类型（re-export 保持既有引用路径） */
export type { IdeWorkspaceRpcReq, IdeWorkspaceRpcResp } from './workspaceRpcShared';

/** 身份迁移 sink 注册（re-export 供 chatRpc 等身份数据持有方注册） */
export { registerIdentityMigrationSink } from './workspaceReferenceCore';

/** 动作分发映射表（各域路由模块合并；动作名全局唯一） */
const handlerMaps: WorkspaceHandlerMap[] = [
  mountHandlers,
  referenceAddHandlers,
  referenceHandlers,
  untitledHandlers,
  untitledSaveHandlers,
  windowTargetHandlers,
  recentsHandlers,
  searchHandlers,
  fsReadHandlers,
  fsTextHandlers,
  mediaHandlers,
  fsWriteHandlers,
  entryHandlers,
  importHandlers,
  assetsHandlers,
  lspHandlers,
  shellHandlers,
  miscHandlers,
  dshWorkspaceHandlers,
];

/** 扁平化后的动作处理器索引 */
const handlers = new Map<string, WorkspaceActionHandler>(
  handlerMaps.flatMap((map) => Object.entries(map)),
);

/** 清空工作区存储（重置 IDE 数据目录用；符号索引缓存联动失效） */
export function clearIdeWorkspaceStore(): void {
  clearSymbolIndexStore();
  clearWorkspaceSnapshotStore();
  clearDshWorkspaceRegistry();
}

/** RPC 入口 props 类型 */
type Props = LogicFuncProps<IdeWorkspaceRpcReq, IdeWorkspaceRpcResp>;

/**
 * /ide/workspace/rpc 入口：IDE 工作区目录挂载、文件树与磁盘读写。
 *
 * 顶层异常守卫：入口段（快照/窗口根解析）或动作 handler 的未捕获异常统一转
 * 结构化失败（ok:false），不再透传为 HTTP 500——渲染层此前只能看到无线索的
 * 「服务器错误」，主进程日志也没有对应堆栈可查。
 */
export default async function (props: Props): Promise<IdeWorkspaceRpcResp> {
  /** 动作名（入口段异常时保留已解析值，供错误日志定位） */
  let action = 'unknown';
  /** 调用窗口身份（错误日志定位用，缺省 '-'） */
  let winLabel = '-';
  try {
    const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
    action = asString(body.action) || 'unknown';
    // info 窗口身份：缺省回空串保持 legacy 全局语义，仅日志展示用 '-'
    const yunaWinId = asString(body.yunaWinId);
    winLabel = yunaWinId || '-';
    const args = Array.isArray(body.args) ? body.args : [];
    const snapshot = readSnapshot();
    // info 窗口级工作区隔离：有窗口身份按自身条目解析（含显式空工作区），仅无窗口身份才回落全局快照
    const root = readIdeRootForWindow(yunaWinId);
    // info 窗口根注册表条目：.yuna-workspace 文件挂载需按 configPath 组装 folder
    const winRootEntry = readWindowRootEntryForCaller(yunaWinId);
    // info folder 列表：窗口条目存在按窗口组装（身份按条目派生），无窗口身份按全局快照组装
    const folders = winRootEntry
      ? buildFoldersForWindowEntry(snapshot, winRootEntry)
      : buildCurrentFolders(snapshot);

    const handler = handlers.get(action);
    if (!handler) {
      return { ok: false, error: `unknown-ide-workspace-action: ${action}` };
    }
    return await handler({ action, args, yunaWinId, root, folders, winRootEntry, snapshot });
  } catch (error) {
    // info 顶层异常转结构化失败：完整堆栈落 errorLogger（含动作与窗口身份），渲染层按既有 ok:false 分支展示
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error && error.stack ? error.stack : '';
    errorLogger.error(
      `[WORKSPACE_RPC_ERROR] action=${action} win=${winLabel} message=${redactSensitiveInfo(message)}${stack ? ` stack=${redactSensitiveInfo(stack)}` : ''}`,
    );
    return { ok: false, error: 'workspace-rpc-internal-error' };
  }
}
