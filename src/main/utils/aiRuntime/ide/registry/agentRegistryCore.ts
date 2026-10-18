// info 进程级 agent 注册表：主会话 + 全部子代理/advisor，按稳定 id 索引
// info 会话创建时显式登记；终态 agent 保留为 idle/parked（sessionFile 保留供复活），仅显式释放时移除

// info agent 类别（main/sub 为面向用户的代理树；advisor 为被动审阅转录，不可作为对等方）
export type AgentKind = 'main' | 'sub' | 'advisor';

// info agent 运行状态
export type AgentStatus = 'running' | 'idle' | 'parked' | 'aborted';

// info agent 登记项
export interface AgentRef {
  // info 稳定 id
  id: string;
  // info 展示名
  displayName: string;
  // info 类别
  kind: AgentKind;
  // info 父代理 id（子代理）
  parentId?: string;
  // info 运行状态
  status: AgentStatus;
  // info 会话文件路径（无 live 会话时仍保留供复活）
  sessionFile: string | null;
  // info 工件目录（跨会话枚举锚点）
  artifactsDir: string | null;
  // info 创建时间
  createdAt: number;
  // info 最近活动时间
  lastActivity: number;
}

// info 注册输入
export interface RegisterInput {
  // info 稳定 id
  id: string;
  // info 展示名
  displayName: string;
  // info 类别
  kind: AgentKind;
  // info 父代理 id
  parentId?: string;
  // info 初始状态（缺省 running）
  status?: AgentStatus;
  // info 会话文件路径
  sessionFile?: string | null;
  // info 工件目录
  artifactsDir?: string | null;
  // info 创建时间（从持久化历史恢复时用）
  createdAt?: number;
  // info 最近活动时间（从持久化历史恢复时用）
  lastActivity?: number;
}

// info 注册表事件
export type RegistryEvent =
  | { type: 'registered'; ref: AgentRef }
  | { type: 'status_changed'; ref: AgentRef }
  | { type: 'metadata_changed'; ref: AgentRef }
  | { type: 'removed'; ref: AgentRef };

// info 事件监听器
export type RegistryListener = (event: RegistryEvent) => void;

// info 进程级 agent 注册表
export class AgentRegistryCore {
  // info 全局单例
  private static globalInstance: AgentRegistryCore | undefined;

  // info 取全局单例（不存在则创建）
  static global(): AgentRegistryCore {
    if (!AgentRegistryCore.globalInstance) {
      AgentRegistryCore.globalInstance = new AgentRegistryCore();
    }
    return AgentRegistryCore.globalInstance;
  }

  // info 重置全局单例（测试用）
  static resetGlobalForTests(): void {
    AgentRegistryCore.globalInstance = new AgentRegistryCore();
  }

  // info id → 登记项
  private refs = new Map<string, AgentRef>();
  // info 事件监听器
  private listeners = new Set<RegistryListener>();

  // info 登记 agent（同 id 覆盖）
  register(input: RegisterInput): AgentRef {
    const now = Date.now();
    const ref: AgentRef = {
      id: input.id,
      displayName: input.displayName,
      kind: input.kind,
      parentId: input.parentId,
      status: input.status ?? 'running',
      sessionFile: input.sessionFile ?? null,
      artifactsDir: input.artifactsDir ?? null,
      createdAt: input.createdAt ?? now,
      lastActivity: input.lastActivity ?? now,
    };
    this.refs.set(ref.id, ref);
    this.emit({ type: 'registered', ref });
    return ref;
  }

  // info 按 id 移除
  unregister(id: string): boolean {
    const ref = this.refs.get(id);
    if (!ref) return false;
    this.refs.delete(id);
    this.emit({ type: 'removed', ref });
    return true;
  }

  // info 按 id 取登记项
  get(id: string): AgentRef | undefined {
    return this.refs.get(id);
  }

  // info 全部登记项（注册顺序）
  list(): AgentRef[] {
    return [...this.refs.values()];
  }

  // info 对 id 可见的活跃 agent（running|idle，排除自身与 advisor）
  listVisibleTo(id: string): AgentRef[] {
    return this.list().filter(
      (ref) => ref.id !== id && ref.kind !== 'advisor' && (ref.status === 'running' || ref.status === 'idle'),
    );
  }

  // info 更新状态（未知 id 返回 false；同状态幂等）
  setStatus(id: string, status: AgentStatus): boolean {
    const ref = this.refs.get(id);
    if (!ref) return false;
    if (ref.status === status) return true;
    ref.status = status;
    ref.lastActivity = Date.now();
    this.emit({ type: 'status_changed', ref });
    return true;
  }

  // info 停放 agent（终态保留会话文件供复活；listVisibleTo 不再可见）
  park(id: string): boolean {
    return this.setStatus(id, 'parked');
  }

  // info 复活停放 agent（回 running；未知 id 返回 false）
  revive(id: string): boolean {
    const ref = this.refs.get(id);
    if (!ref) return false;
    return this.setStatus(id, 'running');
  }

  // info 绑定会话（设置 sessionFile/artifactsDir，刷新活动时间）
  attachSession(id: string, sessionFile: string, artifactsDir?: string | null): boolean {
    const ref = this.refs.get(id);
    if (!ref) return false;
    ref.sessionFile = sessionFile;
    if (artifactsDir !== undefined) {
      ref.artifactsDir = artifactsDir;
    }
    ref.lastActivity = Date.now();
    this.emit({ type: 'metadata_changed', ref });
    return true;
  }

  // info 解绑会话（清 sessionFile/artifactsDir，保留登记项）
  detachSession(id: string): boolean {
    const ref = this.refs.get(id);
    if (!ref) return false;
    ref.sessionFile = null;
    ref.artifactsDir = null;
    this.emit({ type: 'metadata_changed', ref });
    return true;
  }

  // info 订阅变更（返回取消订阅函数）
  onChange(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // info 派发事件（监听器异常不得中断派发）
  private emit(event: RegistryEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // info 监听器异常隔离
      }
    }
  }
}
