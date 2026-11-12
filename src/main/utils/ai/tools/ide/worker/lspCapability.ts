// info worker 侧 LSP 能力域：yuna 设置映射 + omp LSP 管理操作封装 + 事件回推
// info omp lsp 子系统经 '@oh-my-pi/pi-coding-agent/lsp' 依赖集成（18.12.5+）
// info 管理操作动态 import，映射/守卫为纯函数可单测；import 失败降级为错误文本不抛出

import { isLspManageOp, type IdeLspEventType } from '../protocol';
import {
  isYunaLspEnabled,
  isYunaLspOverrides,
  mapYunaLspOverridesToOmp,
  type YunaLspOverrides,
} from '../lspSettingsRuntime';

/** 共享映射/守卫 re-export（worker 侧调用面） */
export { isYunaLspEnabled, isYunaLspOverrides, mapYunaLspOverridesToOmp };
export type { YunaLspOverrides };

/** 文件诊断结果（内核轨主进程消费形状） */
export interface YunaLspFileDiagnostics {
  /** 服务器名称（存在时） */
  server?: string;
  /** 格式化诊断消息列表（file:line:col [severity] msg） */
  messages: string[];
  /** 汇总行（N error(s), M warning(s) / OK） */
  summary: string;
  /** 采集过程是否出错（出错时 messages 不可信） */
  errored: boolean;
}

/** 落盘直写同步结果（格式化重写 or 诊断回注） */
export interface LspSyncOutcome {
  /** formatOnWrite 生效且内容被格式化改写（finalContent 需主进程重写磁盘） */
  formatted: boolean;
  /** 格式化后的全文（formatted=true 时存在） */
  finalContent?: string;
  /** 诊断结果（开关关闭或延后时为 null） */
  diagnostics: YunaLspFileDiagnostics | null;
}

/** LSP 能力域依赖（帧写出与当前 overrides 读取由宿主注入） */
export interface LspCapabilityDeps {
  /** 写出帧到主进程 */
  send: (frame: { type: 'lsp-event'; event: IdeLspEventType; payload: unknown }) => void;
  /** 读取当前生效的 yuna lsp overrides（设置变更时返回新值） */
  getOverrides: () => YunaLspOverrides | undefined;
}

/** LSP 能力域对外能力 */
export interface LspCapability {
  /** 会话创建时注入：Settings.isolated overrides + 共享 LSP 持有接线（幂等） */
  activate: () => void;
  /** 取当前 overrides 的 omp 点分键形态（供 Settings.isolated 使用） */
  getOmpOverrides: () => Record<string, unknown>;
  /** 处理 lsp-manage 帧（warmup/status/reload/shutdown），返回结果载荷 */
  handleManage: (manageOp: string, cwd?: string) => Promise<unknown>;
  /** 落盘后 LSP 直写同步 + 格式化 + 诊断采集（flush=false 时仅直写与格式化，跳过诊断采集）；null 表示静默跳过 */
  handleSync: (
    cwd: string,
    absPath: string,
    content: string,
    kind: 'write' | 'edit',
    sessionKey: string,
    flush: boolean,
  ) => Promise<LspSyncOutcome | null>;
  /** 落盘直写 + 内联未取到诊断时转延迟通道回推（写路径主入口；sessionKey 供线程路由） */
  handleSyncWithDeferral: (
    cwd: string,
    absPath: string,
    content: string,
    sessionKey: string,
    kind: 'write' | 'edit',
    flush: boolean,
  ) => Promise<LspSyncOutcome | null>;
  /** 格式化重写后的保存通知（didSave）；尽力而为 */
  handleSave: (cwd: string, absPath: string) => Promise<void>;
  /** 延迟诊断回推（writethrough onDeferredDiagnostics 回调转发点） */
  emitDeferredDiagnostics: (payload: unknown) => void;
  /** 确保 omp theme 全局就绪（lsp 工具工厂调用前兜底；幂等） */
  ensureOmpThemePublic: () => Promise<void>;
  /** worker 退出清理（shutdownAll） */
  dispose: () => Promise<void>;
}

/** 模块级共享 LSP 持有句柄（持有栈语义；进程内只持有一份，退出时释放） */
let sharedLspHold: import('@oh-my-pi/pi-coding-agent/lsp/client').IdeSharedLspHold | null = null;

/** omp pi-tui theme 已初始化标记（LspTool 渲染面依赖 theme 全局；无头 worker 需显式初始化） */
let ompThemeApplied = false;

/**
 * 确保 omp theme 全局就绪（幂等；LspTool 的格式化路径读取 theme.status 等字段，未初始化会抛运行时异常）。
 * 经 omp 主入口取 ensureThemeSync：与 BUILTIN_TOOLS 同一模块图（bundle 内同实例），
 * 避免运行时 import 解析到 node_modules 独立副本导致初始化作用错位。
 */
async function ensureOmpTheme(): Promise<void> {
  if (ompThemeApplied) return;
  try {
    const omp = await import('@oh-my-pi/pi-coding-agent');
    omp.ensureThemeSync?.();
    ompThemeApplied = true;
  } catch {
    // info theme 初始化失败不阻断 LSP 功能本体（仅影响 omp 工具的着色渲染面）
  }
}

/** 创建 LSP 能力域（每次进程启动一次，宿主持有） */
export function createLspCapability(deps: LspCapabilityDeps): LspCapability {
  /** 总开关判定（唯一真相源：宿主注入的 overrides；直写各入口统一先行短路） */
  const isEnabled = (): boolean => isYunaLspEnabled(deps.getOverrides());

  /** 会话级诊断账本（按 sessionKey 持有；已展示诊断折叠，只回传新增） */
  const ledgerByKey = new Map<
    string,
    import('@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger').DiagnosticsLedger
  >();

  /** 取指定会话的账本（懒创建；deduplicate 关闭时不建账本返回 undefined） */
  const getLedger = async (
    sessionKey: string,
  ): Promise<import('@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger').DiagnosticsLedger | undefined> => {
    if (deps.getOverrides()?.diagnosticsDeduplicate === false) {
      return undefined;
    }
    const existing = ledgerByKey.get(sessionKey);
    if (existing) return existing;
    const mod = await import('@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger');
    const ledger = new mod.DiagnosticsLedger();
    ledgerByKey.set(sessionKey, ledger);
    return ledger;
  };

  /** 上报 startup 事件（主进程日志观测内核就绪状态；不启动进程） */
  const reportStartup = async (): Promise<void> => {
    try {
      const lsp = await import('@oh-my-pi/pi-coding-agent/lsp');
      deps.send({
        type: 'lsp-event',
        event: 'startup',
        payload: { started: lsp.getLspStatus() },
      });
    } catch {
      /* info 状态采集失败不阻断激活 */
    }
  };

  /** 接线共享 LSP 持有（首次建立句柄，之后跟随设置变化，避免重复入栈） */
  const applySharedLsp = async (): Promise<void> => {
    const shared = deps.getOverrides()?.shared;
    if (sharedLspHold) {
      // info 已持有：仅跟随设置变化
      if (shared !== undefined) sharedLspHold.set(shared);
      return;
    }
    const client = await import('@oh-my-pi/pi-coding-agent/lsp/client');
    sharedLspHold = client.holdSharedLsp(shared ?? true);
  };

  /** 激活：接线共享开关 + theme 全局初始化（幂等），完成后上报 startup 事件 */
  const activate = (): void => {
    void ensureOmpTheme();
    void applySharedLsp()
      .then(() => reportStartup())
      .catch(() => {
        /* info omp lsp 加载失败时保持默认私有 spawn，不阻断 worker */
      });
  };

  /** 取 omp 点分键形态的 overrides */
  const getOmpOverrides = (): Record<string, unknown> => mapYunaLspOverridesToOmp(deps.getOverrides());

  /** 处理管理操作：动态 import omp lsp，失败降级为错误文本 */
  const handleManage = async (manageOp: string, cwd?: string): Promise<unknown> => {
    if (!isLspManageOp(manageOp)) {
      throw new Error(`未知 LSP 管理操作: ${manageOp}`);
    }
    const lsp = await import('@oh-my-pi/pi-coding-agent/lsp');
    switch (manageOp) {
      case 'warmup': {
        if (!cwd) throw new Error('warmup 需要 cwd（工作区根）');
        const result = await lsp.warmupLspServers(cwd);
        return result;
      }
      case 'status': {
        // info 状态 = 发现（配置面）+ 存活（进程面）；发现以 cwd 为准，未传 cwd 时仅报存活
        const started = lsp.getLspStatus();
        if (!cwd) return { started };
        const discovered = await lsp.discoverStartupLspServers(cwd);
        return { discovered, started };
      }
      case 'reload': {
        // info 重载语义：清 per-cwd 配置缓存（磁盘变更可见）→ 关停配置已替换的旧客户端
        // info（identity-aware key 失配）→ 清负缓存 → 无 cwd 时全量关停（下次调用按新配置重建）
        const client = await import('@oh-my-pi/pi-coding-agent/lsp/client');
        if (cwd) {
          const configMod = await import('@oh-my-pi/pi-coding-agent/lsp/config');
          configMod.configCache.delete(cwd);
          const refreshed = configMod.getConfig(cwd);
          const servers = configMod.getLspServers(refreshed);
          await client.shutdownStaleClients(cwd, servers);
          for (const [, serverConfig] of servers) {
            client.clearInitializationFailure(serverConfig, cwd);
          }
        }
        await applySharedLsp();
        // info 有 cwd 时保留存活实例，仅替换失配项；无 cwd 时全量关停
        if (!cwd) {
          await client.shutdownAll();
        }
        return { reloaded: true, ...(cwd ? { cwd } : {}) };
      }
      case 'shutdown': {
        const client = await import('@oh-my-pi/pi-coding-agent/lsp/client');
        await client.shutdownAll();
        return { stopped: true };
      }
      default:
        throw new Error(`未知 LSP 管理操作: ${manageOp}`);
    }
  };

  /** 延迟诊断经 lsp-event 帧回推主进程 */
  const emitDeferredDiagnostics = (payload: unknown): void => {
    // info 总开关关闭：丢弃延迟诊断，避免向界面回注已停用的诊断
    if (!isEnabled()) {
      return;
    }
    deps.send({ type: 'lsp-event', event: 'deferred-diagnostics', payload });
  };

  /** 落盘后 LSP 直写同步 + 格式化 + 诊断采集；返回 null 表示无服务器/静默跳过 */
  const handleSync = async (
    cwd: string,
    absPath: string,
    content: string,
    kind: 'write' | 'edit',
    sessionKey: string,
    flush: boolean,
  ): Promise<LspSyncOutcome | null> => {
    if (!isEnabled()) {
      return null;
    }
    try {
      const [serversMod, diagnosticsMod] = await Promise.all([
        import('@oh-my-pi/pi-coding-agent/lsp/config'),
        import('@oh-my-pi/pi-coding-agent/lsp/diagnostics'),
      ]);
      const config = serversMod.getConfig(cwd);
      const servers = serversMod.getServersForFile(config, absPath);
      if (servers.length === 0) {
        return null;
      }
      // info 全文直写（didOpen/didChange）；诊断采集按写/编辑开关判定（G3）
      const { syncFileContent, notifyFileSaved } = await import(
        '@oh-my-pi/pi-coding-agent/lsp/servers'
      );
      await syncFileContent(absPath, content, cwd, servers);
      // info formatOnWrite（G2）：LSP/linter 格式化；内容变更时返回主进程重写，诊断延后到二次 sync 采集
      if (deps.getOverrides()?.formatOnWrite === true) {
        const format = await diagnosticsMod.formatContent(absPath, content, cwd, servers);
        if (!format.unsupported && !format.failed && format.content !== content) {
          // info 把格式化后内容同步给内核（内存态），主进程随后重写磁盘并触发二次 sync/诊断
          await syncFileContent(absPath, format.content, cwd, servers);
          return { formatted: true, finalContent: format.content, diagnostics: null };
        }
      }
      await notifyFileSaved(absPath, cwd, servers);
      // info flush=false：批量写延迟采集模式，仅完成直写+didSave，诊断由轮末 flush 调用采集（G4）
      if (!flush) {
        return { formatted: false, diagnostics: null };
      }
      // info 诊断开关：write 档 diagnosticsOnWrite / edit 档 diagnosticsOnEdit（关闭即静默跳过采集）
      const overrides = deps.getOverrides();
      const diagnosticsEnabled =
        kind === 'write' ? overrides?.diagnosticsOnWrite !== false : overrides?.diagnosticsOnEdit === true;
      if (!diagnosticsEnabled) {
        return { formatted: false, diagnostics: null };
      }
      const result = await diagnosticsMod.getDiagnosticsForFile(absPath, cwd, servers);
      if (!result) {
        return null;
      }
      // info 账本去重（G7）：已展示诊断折叠，只回传新增（deduplicate 关闭时直通）
      const ledger = await getLedger(sessionKey);
      const reduced = ledger
        ? ledger.reduce(absPath, {
            server: result.server,
            messages: result.messages,
            summary: result.summary,
            errored: result.errored,
          })
        : result;
      if (reduced.messages.length === 0) {
        return { formatted: false, diagnostics: null };
      }
      return {
        formatted: false,
        diagnostics: {
          server: reduced.server,
          messages: reduced.messages,
          summary: reduced.summary,
          errored: reduced.errored,
        },
      };
    } catch {
      // info 内核未就绪/服务器不可用：静默跳过回注（写盘不受影响）
      return null;
    }
  };

  /** 落盘后 LSP 直写同步 + 延迟诊断回推（诊断超时时转 lsp-event 帧异步回推，不阻塞返回） */
  const handleSyncWithDeferral = async (
    cwd: string,
    absPath: string,
    content: string,
    sessionKey: string,
    kind: 'write' | 'edit',
    flush: boolean,
  ): Promise<LspSyncOutcome | null> => {
    // info 总开关关闭：最外层短路，避免内联返回 null 后延迟通道又重建服务器
    if (!isEnabled()) {
      return null;
    }
    const inline = await handleSync(cwd, absPath, content, kind, sessionKey, flush);
    if (inline) {
      // info 格式化重写场景：诊断延后到主进程二次 sync（此处直接返回，不走延迟通道）
      return inline;
    }
    const overrides = deps.getOverrides();
    const diagnosticsEnabled =
      kind === 'write' ? overrides?.diagnosticsOnWrite !== false : overrides?.diagnosticsOnEdit === true;
    if (!diagnosticsEnabled || !flush) {
      // info flush=false（批量写延迟模式）不走延迟通道：诊断由轮末 flush 调用统一采集
      return null;
    }
    // info 内联窗口未取到诊断：后台再等一轮（延迟预算 = max(12s, requestTimeout)，omp 同款语义），
    // 到达后经 lsp-event 帧回推主进程
    void (async () => {
      try {
        const [serversMod, diagnosticsMod] = await Promise.all([
          import('@oh-my-pi/pi-coding-agent/lsp/config'),
          import('@oh-my-pi/pi-coding-agent/lsp/diagnostics'),
        ]);
        const config = serversMod.getConfig(cwd);
        const servers = serversMod.getServersForFile(config, absPath);
        if (servers.length === 0) {
          return;
        }
        const deferredMs = diagnosticsMod.deferredDiagnosticsWaitMs(deps.getOverrides()?.requestTimeout);
        const result = await diagnosticsMod.getDiagnosticsForFile(absPath, cwd, servers, {
          timeoutMs: deferredMs,
        });
        if (result && result.messages.length > 0) {
          emitDeferredDiagnostics({
            sessionKey,
            entry: {
              path: absPath,
              summary: result.summary,
              messages: result.messages,
              errored: result.errored,
            },
          });
        }
      } catch {
        /* info 延迟采集失败静默 */
      }
    })();
    return null;
  };

  /** 格式化重写后的保存通知（didSave 扇出到同文件服务器）；尽力而为 */
  const handleSave = async (cwd: string, absPath: string): Promise<void> => {
    // info 总开关关闭：不向任何存活客户端扇出 didSave
    if (!isEnabled()) {
      return;
    }
    try {
      const [serversMod, configMod] = await Promise.all([
        import('@oh-my-pi/pi-coding-agent/lsp/servers'),
        import('@oh-my-pi/pi-coding-agent/lsp/config'),
      ]);
      const config = configMod.getConfig(cwd);
      const servers = configMod.getServersForFile(config, absPath);
      if (servers.length === 0) return;
      await serversMod.notifyFileSaved(absPath, cwd, servers);
    } catch {
      /* info 保存通知失败不阻断主进程写盘结果 */
    }
  };

  /** 退出清理：释放共享持有并关停全部语言服务器进程 */
  const dispose = async (): Promise<void> => {
    try {
      const client = await import('@oh-my-pi/pi-coding-agent/lsp/client');
      sharedLspHold?.release();
      sharedLspHold = null;
      await client.shutdownAll();
    } catch {
      /* info 清理路径尽力而为，不阻断 worker 退出 */
    }
  };

  return { activate, getOmpOverrides, handleManage, handleSync, handleSyncWithDeferral, handleSave, emitDeferredDiagnostics, ensureOmpThemePublic: ensureOmpTheme, dispose };
}
