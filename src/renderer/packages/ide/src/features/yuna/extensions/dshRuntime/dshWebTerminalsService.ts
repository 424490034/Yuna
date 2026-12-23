/**
 * dshWebTerminalsService — 官方 webTerminals 服务的 IDE 内核等价实现（渲染层）。
 *
 * 基于 IDE 终端窗口的 term:* RPC：
 *   term:listBuiltinProfiles / term:sessionCreate / term:sessionSubscribe /
 *   term:sessionWrite / term:sessionResize / term:sessionRename / term:sessionKill / term:sessionList
 * 以及 shell.subscribeTerminalSessionData / subscribeTerminalSessionExit 事件面。
 */
import { createSnapshotStore, type SnapshotStore } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';

/** IDE 终端 RPC 所需的最小 shell 面 */
interface DshTerminalShellApi {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  subscribeTerminalSessionData?: (callback: (id: string, data: string, seq: number) => void) => () => void;
  subscribeTerminalSessionExit?: (callback: (id: string, code: unknown) => void) => () => void;
}

/** 取得当前窗口的 shell 面 */
function terminalShell(): DshTerminalShellApi | undefined {
  const shell = (typeof window !== 'undefined' ? window.yunaShell : undefined) as unknown as DshTerminalShellApi | undefined;
  return shell && typeof shell.invoke === 'function' ? shell : undefined;
}

/** 终端 shell 选项（官方 TerminalShell 同形） */
export interface DshTerminalShell {
  readonly path: string;
  readonly args: readonly string[];
  readonly name: string;
}

/** 终端视图状态（官方 TerminalViewState 消费子集） */
export interface DshWebTerminalViewState {
  /** 连接阶段 */
  readonly phase: 'idle' | 'loading' | 'creating' | 'connecting' | 'connected' | 'disconnected' | 'closing' | 'closed' | 'failed';
  /** 终端标题 */
  readonly title?: string;
  /** 是否可写 */
  readonly writable: boolean;
  /** 待渲染的屏幕帧 */
  readonly render?: {
    readonly revision: number;
    readonly frame: { readonly type: 'output'; readonly sequence: number; readonly data: string };
  };
  /** 失败原因 */
  readonly error?: string;
}

/** 终端视图（官方 TerminalView 消费面） */
export interface DshWebTerminalView {
  /** 终端身份（IDE 终端 session id） */
  readonly id: string;
  /** 可观察视图状态 */
  readonly state: SnapshotStore<DshWebTerminalViewState>;
  /** 挂载视图并开始接收输出；返回卸载函数 */
  mount(): () => void;
  /** 重新拉取当前终端快照 */
  refresh(): Promise<void>;
  /** 建立连接（必要时创建终端会话） */
  connect(): void;
  /** 确认已渲染的修订号（IDE 端无上行窗口，占位实现） */
  acknowledge(revision: number): void;
  /** 写入用户输入 */
  write(data: string, typed?: boolean): void;
  /** 调整终端尺寸 */
  resize(cols: number, rows: number): void;
  /** 重命名终端 */
  rename(title: string): Promise<void>;
  /** 交还控制权（IDE 终端无 agent 控制态，直接成功） */
  handBack(confirmed: boolean): Promise<unknown>;
  /** 关闭终端进程 */
  close(): Promise<void>;
  /** 释放订阅 */
  dispose(): Promise<void>;
}

/** 窗口持有标签项 */
export interface DshRetainedTerminalTab {
  readonly sessionId: string;
  readonly tabId: string;
  readonly contentId: string;
}

/** watch 回调收到的终端清单项（官方 WebTerminalInfo 消费子集） */
export interface DshWebTerminalInfo {
  readonly id: string;
  readonly title: string;
  readonly shell: DshTerminalShell;
  readonly cwd: string;
  readonly cols: number;
  readonly rows: number;
  readonly state: 'running' | 'exited' | 'failed';
  readonly exitCode: number | null;
  readonly origin: 'user' | 'agent';
  readonly control: 'user' | 'agent';
}

/** 关闭失败记录 */
export interface DshTerminalCloseFailure {
  readonly id: string;
  readonly title: string;
  readonly message: string;
}

/** 服务面 */
export interface DshWebTerminalsService {
  readonly closeFailures: SnapshotStore<readonly DshTerminalCloseFailure[]>;
  retainTabs(tabs: readonly DshRetainedTerminalTab[]): void;
  view(sessionId: string, key: string, contentId: string, terminalId?: string, shellPath?: string): DshWebTerminalView;
  watch(sessionId: string, listener: (terminals: readonly DshWebTerminalInfo[]) => void): () => void;
  close(sessionId: string, key: string, contentId: string, terminalId?: string): void;
  boundTerminal(sessionId: string, contentId: string): string | undefined;
  bind(sessionId: string, contentId: string, id: string): void;
  isRepresented(sessionId: string, id: string): boolean;
  launchShells(sessionId: string, signal: AbortSignal): Promise<{ readonly shells: readonly DshTerminalShell[]; readonly selectedShell: string | undefined }>;
  selectShell(path: string): void;
}

/** 创建 webTerminals 服务（每次插件上下文一份视图；绑定与终端进程为窗口级共享） */
export function createDshWebTerminalsService(): DshWebTerminalsService {
  /** sessionId → contentId → terminalId 绑定 */
  const bindings = new Map<string, Map<string, string>>();
  /** sessionId → key → view */
  const views = new Map<string, Map<string, DshWebTerminalView>>();
  /** 已采纳的终端 id */
  const adopted = new Set<string>();
  /** 已关闭的终端 id */
  const closed = new Set<string>();
  /** 窗口持有的标签 */
  let openTabs: readonly DshRetainedTerminalTab[] = [];
  /** 选中的 shell 路径 */
  let selectedShell: string | undefined;
  /** 关闭失败清单 */
  const closeFailures = createSnapshotStore<readonly DshTerminalCloseFailure[]>([]);

  /** 读取绑定 */
  const getBound = (sessionId: string, contentId: string): string | undefined => bindings.get(sessionId)?.get(contentId);
  /** 写入绑定 */
  const setBound = (sessionId: string, contentId: string, id: string): void => {
    let byContent = bindings.get(sessionId);
    if (!byContent) {
      byContent = new Map();
      bindings.set(sessionId, byContent);
    }
    byContent.set(contentId, id);
  };
  /** 删除绑定 */
  const deleteBound = (sessionId: string, contentId: string): void => {
    bindings.get(sessionId)?.delete(contentId);
  };

  /** 创建单个终端视图 */
  const createView = (sessionId: string, key: string, contentId: string, terminalId?: string, shellPath?: string): DshWebTerminalView => {
    /** 视图状态 */
    const state = createSnapshotStore<DshWebTerminalViewState>({ phase: 'idle', writable: false });
    /** IDE 终端 id（绑定后确定） */
    let id = terminalId ?? getBound(sessionId, contentId) ?? '';
    /** 修订号 */
    let revision = 0;
    /** 是否已订阅 */
    let subscribed = false;
    /** 数据取消订阅 */
    let offData: (() => void) | undefined;
    /** 退出取消订阅 */
    let offExit: (() => void) | undefined;
    /** 连接中 Promise（防重复创建） */
    let connecting: Promise<void> | undefined;
    /** 是否已释放 */
    let disposed = false;

    /** 订阅 IDE 终端输出与退出事件 */
    const subscribe = (): void => {
      if (subscribed) return;
      const shell = terminalShell();
      if (!shell) return;
      subscribed = true;
      offData = shell.subscribeTerminalSessionData?.((eventId, data, sequence) => {
        if (eventId !== id) return;
        revision += 1;
        state.set({
          ...state.getSnapshot(),
          phase: 'connected',
          writable: true,
          render: { revision, frame: { type: 'output', sequence, data } },
        });
      });
      offExit = shell.subscribeTerminalSessionExit?.((eventId, code) => {
        if (eventId !== id) return;
        state.set({
          ...state.getSnapshot(),
          phase: 'closed',
          writable: false,
          ...(typeof code === 'number' && code !== 0 ? { error: `exit ${code}` } : {}),
        });
      });
    };

    /** 建立终端会话并订阅（必要时创建） */
    const connectAsync = (): Promise<void> => {
      if (connecting) return connecting;
      connecting = (async () => {
        const shell = terminalShell();
        if (!shell || disposed) {
          state.set({ ...state.getSnapshot(), phase: 'failed', writable: false, error: 'terminal shell unavailable' });
          return;
        }
        state.set({ ...state.getSnapshot(), phase: id ? 'connecting' : 'creating', writable: false });
        try {
          if (!id) {
            /** 创建请求载荷 */
            const payload: Record<string, unknown> = {};
            if (shellPath ?? selectedShell) payload.shell = shellPath ?? selectedShell;
            /** 创建结果 */
            const created = (await shell.invoke('term:sessionCreate', payload)) as
              | { ok: true; session?: { id?: string; title?: string } }
              | { ok?: false; error?: string };
            if (!created?.ok || !created.session?.id) {
              state.set({ ...state.getSnapshot(), phase: 'failed', writable: false, error: 'term:sessionCreate failed' });
              return;
            }
            id = created.session.id;
            setBound(sessionId, contentId, id);
            adopt(id);
            state.set({
              ...state.getSnapshot(),
              title: typeof created.session.title === 'string' ? created.session.title : state.getSnapshot().title,
            });
          }
          /** 订阅快照 */
          const subscribedSlice = (await shell.invoke('term:sessionSubscribe', id)) as
            | { ok: true; slice?: { content?: string; seq?: number; alive?: boolean } }
            | { ok?: false };
          subscribe();
          if (subscribedSlice?.ok && subscribedSlice.slice?.content) {
            revision += 1;
            state.set({
              ...state.getSnapshot(),
              phase: 'connected',
              writable: true,
              render: {
                revision,
                frame: {
                  type: 'output',
                  sequence: typeof subscribedSlice.slice.seq === 'number' ? subscribedSlice.slice.seq : 0,
                  data: subscribedSlice.slice.content,
                },
              },
            });
          } else {
            state.set({ ...state.getSnapshot(), phase: 'connected', writable: true });
          }
        } catch (error) {
          state.set({
            ...state.getSnapshot(),
            phase: 'failed',
            writable: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })();
      return connecting;
    };

    /** 采纳终端 id */
    const adopt = (target: string): void => {
      adopted.add(target);
      closed.delete(target);
    };

    /** 视图对象 */
    const view: DshWebTerminalView = {
      get id(): string {
        return id;
      },
      state,
      mount(): () => void {
        subscribe();
        connectAsync().catch(() => undefined);
        return () => {
          const shell = terminalShell();
          offData?.();
          offExit?.();
          offData = undefined;
          offExit = undefined;
          subscribed = false;
          if (id) void shell?.invoke('term:sessionUnsubscribe', id).catch(() => undefined);
        };
      },
      refresh(): Promise<void> {
        const shell = terminalShell();
        if (!shell || !id) return Promise.resolve();
        return connectAsync();
      },
      connect(): void {
        connectAsync().catch(() => undefined);
      },
      acknowledge(_revision: number): void {
        // IDE 终端自身管理流控，此处无需确认
      },
      write(data: string, _typed?: boolean): void {
        const shell = terminalShell();
        if (!shell || !id) return;
        void shell.invoke('term:sessionWrite', id, data).catch(() => undefined);
      },
      resize(cols: number, rows: number): void {
        const shell = terminalShell();
        if (!shell || !id) return;
        void shell.invoke('term:sessionResize', id, cols, rows).catch(() => undefined);
      },
      async rename(title: string): Promise<void> {
        const shell = terminalShell();
        if (!shell || !id) return;
        await shell.invoke('term:sessionRename', id, title);
        state.set({ ...state.getSnapshot(), title });
      },
      async handBack(_confirmed: boolean): Promise<unknown> {
        // IDE 终端没有 agent 控制态：直接视为成功交还
        return { ok: true };
      },
      async close(): Promise<void> {
        const shell = terminalShell();
        if (!shell || !id) return;
        state.set({ ...state.getSnapshot(), phase: 'closing', writable: false });
        try {
          await shell.invoke('term:sessionKill', id);
        } catch (error) {
          closeFailures.set([...closeFailures.getSnapshot(), {
            id, title: state.getSnapshot().title ?? key, message: error instanceof Error ? error.message : String(error),
          }]);
        }
        closed.add(id);
        state.set({ ...state.getSnapshot(), phase: 'closed', writable: false });
      },
      async dispose(): Promise<void> {
        disposed = true;
        offData?.();
        offExit?.();
        offData = undefined;
        offExit = undefined;
        subscribed = false;
      },
    };
    return view;
  };

  /** 按 session 与 key 取视图 */
  const viewFor = (sessionId: string, key: string, contentId: string, terminalId?: string, shellPath?: string): DshWebTerminalView => {
    let byKey = views.get(sessionId);
    if (!byKey) {
      byKey = new Map();
      views.set(sessionId, byKey);
    }
    /** 既有视图 */
    let existing = byKey.get(key);
    if (!existing) {
      existing = createView(sessionId, key, contentId, terminalId, shellPath);
      byKey.set(key, existing);
    }
    return existing;
  };

  return {
    closeFailures,
    retainTabs(tabs: readonly DshRetainedTerminalTab[]): void {
      openTabs = Array.isArray(tabs) ? [...tabs] : [];
    },
    view: viewFor,
    watch(sessionId: string, listener: (terminals: readonly DshWebTerminalInfo[]) => void): () => void {
      const emit = (): void => {
        const shell = terminalShell();
        if (!shell) return;
        void shell.invoke('term:sessionList').then((result) => {
          /** 列表应答 */
          const listed = result as { ok?: boolean; sessions?: Array<Record<string, unknown>> } | undefined;
          if (!listed?.ok || !Array.isArray(listed.sessions)) return;
          /** 本 session 绑定的终端 id 集合 */
          const boundIds = new Set([...(bindings.get(sessionId)?.values() ?? [])]);
          /** 过滤出的终端清单 */
          const mapped: DshWebTerminalInfo[] = [];
          for (const item of listed.sessions) {
            /** 终端 id */
            const id = typeof item.id === 'string' ? item.id : '';
            if (!id || !boundIds.has(id)) continue;
            /** 终端存活态 */
            const alive = item.alive === true;
            mapped.push({
              id,
              title: typeof item.title === 'string' ? item.title : id,
              shell: { path: typeof item.shell === 'string' ? item.shell : '', args: [], name: typeof item.shell === 'string' ? item.shell : '' },
              cwd: typeof item.cwd === 'string' ? item.cwd : '',
              cols: typeof item.cols === 'number' ? item.cols : 80,
              rows: typeof item.rows === 'number' ? item.rows : 24,
              state: alive ? 'running' : 'exited',
              exitCode: null,
              origin: 'user',
              control: 'user',
            });
          }
          listener(mapped);
        }).catch(() => undefined);
      };
      emit();
      return () => undefined;
    },
    close(sessionId: string, key: string, contentId: string, terminalId?: string): void {
      /** 旧视图 */
      const existing = views.get(sessionId)?.get(key);
      /** 待关闭终端 id */
      const id = existing?.id ?? terminalId ?? getBound(sessionId, contentId);
      if (!id) return;
      closed.add(id);
      deleteBound(sessionId, contentId);
      views.get(sessionId)?.delete(key);
      if ((views.get(sessionId)?.size ?? 0) === 0) views.delete(sessionId);
      void existing?.close().catch(() => undefined);
      if (!existing) {
        const shell = terminalShell();
        void shell?.invoke('term:sessionKill', id).catch(() => undefined);
      }
    },
    boundTerminal(sessionId: string, contentId: string): string | undefined {
      return getBound(sessionId, contentId);
    },
    bind(sessionId: string, contentId: string, id: string): void {
      setBound(sessionId, contentId, id);
      adopted.add(id);
      closed.delete(id);
    },
    isRepresented(sessionId: string, id: string): boolean {
      if (adopted.has(id) || closed.has(id)) return true;
      for (const candidate of views.get(sessionId)?.values() ?? []) {
        if (candidate.id === id) return true;
      }
      return openTabs.some((tab) => tab.sessionId === sessionId && getBound(sessionId, tab.contentId) === id);
    },
    async launchShells(_sessionId: string, _signal: AbortSignal): Promise<{ readonly shells: readonly DshTerminalShell[]; readonly selectedShell: string | undefined }> {
      const shell = terminalShell();
      if (!shell) return { shells: [], selectedShell: undefined };
      /** 内置终端配置应答 */
      const raw = (await shell.invoke('term:listBuiltinProfiles')) as { ok?: boolean; profiles?: Array<Record<string, unknown>> } | undefined;
      if (!raw?.ok || !Array.isArray(raw.profiles)) return { shells: [], selectedShell: undefined };
      /** 映射为官方 TerminalShell 列表 */
      const shells: DshTerminalShell[] = raw.profiles.flatMap((profile) => {
        /** 配置 shell 路径 */
        const path = typeof profile.shell === 'string' ? profile.shell : '';
        if (!path) return [];
        return [{
          path,
          args: [],
          name: typeof profile.name === 'string' && profile.name ? profile.name : path,
        }];
      });
      /** 当前选中 shell */
      const selected = shells.find((item) => item.path === selectedShell)?.path ?? shells[0]?.path;
      return { shells, selectedShell: selected };
    },
    selectShell(path: string): void {
      selectedShell = path;
    },
  };
}
