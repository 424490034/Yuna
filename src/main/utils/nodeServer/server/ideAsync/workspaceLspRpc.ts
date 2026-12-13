import {
  resolveLspQueryRoot,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { resolveInRoot } from './workspacePath';
import { runGenericLspAction, getGenericLspService } from './lspRpcCore';
import {
  toLegacyDiagnostics,
  toLegacyDocumentSymbols,
  toLegacyHover,
  toLegacyLocations,
} from './workspaceLspStackB';
import type { GenericLspPayload } from './lspRpcCore';
import {
  getLspStatus,
  removeLspServer,
  setLanguageSupportEnabled,
  setLspServerEnabled,
  setWorkspaceBridge,
  setWorkspaceDiagnostics,
  startLspInstall,
} from './lspControlCore';
import { LSP_SERVER_REGISTRY } from '../../../aiRuntime/ide/lsp/lspServerRegistry';
import type { LspServerId } from '../../../aiRuntime/ide/lsp/lspServerTypes';

/** LSP 查询与管理动作 */
export const lspHandlers: WorkspaceHandlerMap = {
  // info LSP 诊断查询（agent 工具与问题面板数据源；栈 B 通用 LSP 承接；可选 rootKey 指向参考项目）
  'workspace:lsp:diagnostics': async ({ folders, root, args }) => {
    const relPath = asString(argAt(args, 0));
    const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 1)));
    if (!lspRoot || !relPath) {
      return { ok: false, error: 'invalid-lsp-payload' };
    }
    try {
      const genericService = getGenericLspService();
      const filePath = resolveInRoot(lspRoot.absPath, relPath);
      if (!filePath) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const pulled = await genericService.pullDiagnostics(lspRoot.absPath, filePath);
      const diagnostics = toLegacyDiagnostics(pulled.diagnostics);
      return {
        ok: true,
        diagnostics,
        rootKey: lspRoot.rootKey,
        ...(pulled.unreported.length > 0 ? { unreported: pulled.unreported } : {}),
        ...(pulled.unchanged.length > 0 ? { unchanged: pulled.unchanged } : {}),
        ...(pulled.failed.length > 0 ? { failed: pulled.failed } : {}),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  // info LSP 跳转定义（栈 B 通用 LSP 承接；响应回显归属 rootKey 供渲染层打开目标 tab）
  'workspace:lsp:definition': async ({ folders, root, args }) => {
    const relPath = asString(argAt(args, 0));
    const line = Number(argAt(args, 1)) || 1;
    const character = Number(argAt(args, 2)) || 1;
    const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 3)));
    if (!lspRoot || !relPath) {
      return { ok: false, error: 'invalid-lsp-payload' };
    }
    try {
      const genericService = getGenericLspService();
      const filePath = resolveInRoot(lspRoot.absPath, relPath);
      if (!filePath) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const result = await genericService.query({
        workspaceRoot: lspRoot.absPath,
        filePath,
        kind: 'definition',
        line,
        character,
      });
      const locations = toLegacyLocations(result, lspRoot.absPath, filePath);
      return { ok: true, locations, rootKey: lspRoot.rootKey };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  // info LSP 悬停提示（栈 B 通用 LSP 承接；可选 rootKey 指向参考项目）
  'workspace:lsp:hover': async ({ folders, root, args }) => {
    const relPath = asString(argAt(args, 0));
    const line = Number(argAt(args, 1)) || 1;
    const character = Number(argAt(args, 2)) || 1;
    const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 3)));
    if (!lspRoot || !relPath) {
      return { ok: false, error: 'invalid-lsp-payload' };
    }
    try {
      const genericService = getGenericLspService();
      const filePath = resolveInRoot(lspRoot.absPath, relPath);
      if (!filePath) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const result = await genericService.query({
        workspaceRoot: lspRoot.absPath,
        filePath,
        kind: 'hover',
        line,
        character,
      });
      return { ok: true, hover: toLegacyHover(result) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  // info LSP 文件内符号（面包屑符号段数据源；可选 rootKey 指向参考项目）
  'workspace:lsp:documentSymbol': async ({ folders, root, args }) => {
    const relPath = asString(argAt(args, 0));
    const lspRoot = resolveLspQueryRoot(folders, root, asString(argAt(args, 1)));
    if (!lspRoot || !relPath) {
      return { ok: false, error: 'invalid-lsp-payload' };
    }
    try {
      const genericService = getGenericLspService();
      const filePath = resolveInRoot(lspRoot.absPath, relPath);
      if (!filePath) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const result = await genericService.query({
        workspaceRoot: lspRoot.absPath,
        filePath,
        kind: 'documentSymbol',
        line: 1,
        character: 1,
      });
      return {
        ok: true,
        items: toLegacyDocumentSymbols(result),
        rootKey: lspRoot.rootKey,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  // info 通用 LSP 单入口：下载型语言服务器的文档同步与语义查询（渲染层 provider 数据源）
  'workspace:lsp:generic': async ({ folders, root, args }) => {
    const lspPayload = asRecord(argAt(args, 0)) as GenericLspPayload;
    const lspRoot = resolveLspQueryRoot(folders, root, asString(lspPayload.rootKey));
    if (!lspRoot) {
      return { ok: false, error: 'no-workspace' };
    }
    try {
      return await runGenericLspAction(lspPayload, lspRoot.absPath, getGenericLspService());
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  // info 语言服务器管理：状态查询 / 安装 / 卸载 / 启停（设置面板数据源）
  'workspace:lsp:manage': async ({ args }) => {
    const managePayload = asRecord(argAt(args, 0));
    const op = asString(managePayload.op);
    const serverId = asString(managePayload.id) as LspServerId;
    // info 入口白名单：消费 serverId 的动作必须命中注册表，杜绝越界形态透传到文件系统删除链路
    if ((op === 'install' || op === 'uninstall' || op === 'setServerEnabled') &&
      !LSP_SERVER_REGISTRY.some((entry) => entry.id === serverId)) {
      return { ok: false, error: 'unknown-server' };
    }
    try {
      switch (op) {
        case 'status':
          return { ok: true, ...(await getLspStatus()) };
        case 'install':
          return startLspInstall(serverId);
        case 'uninstall':
          return await removeLspServer(serverId);
        case 'setEnabled':
          return await setLanguageSupportEnabled(managePayload.enabled === true);
        case 'setWorkspaceBridge':
          return await setWorkspaceBridge(managePayload.enabled === true);
        case 'setWorkspaceDiagnostics':
          return setWorkspaceDiagnostics(managePayload.enabled === true);
        case 'setServerEnabled':
          return await setLspServerEnabled(serverId, managePayload.enabled === true);
        default:
          return { ok: false, error: 'invalid-action' };
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
};
