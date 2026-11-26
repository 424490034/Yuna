/**
 * workpoolCore — 子代理工作池纯核心（洋葱圈 Core 层）
 *
 * 语义：一个具名工作池持有若干 keep-alive 子代理 worker；`push` 把独立工作项入队，
 * 池按并发上限与负载把工作项批量派发给空闲 worker 复用其会话；`status/peek/close`
 * 查询与收尾；`waitForDrain` 等全部工作项结算。
 *
 * 零 IO：worker 的创建 / 批量派发 / 取消由宿主注入（WorkPoolHost），便于单测与复用。
 */

/** 工作项状态 */
export type WorkPoolItemStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** 单个用户工作项 */
export interface WorkPoolItem {
  /** 项 id（<poolName>#<seq>） */
  id: string;
  /** 池内单调序号 */
  seq: number;
  /** 工作项文本 */
  text: string;
  /** 被派发到的 worker id（未派发时缺省） */
  agentId?: string;
  /** 所属批次 id（未派发时缺省） */
  batchId?: string;
  /** 状态 */
  status: WorkPoolItemStatus;
}

/** worker 状态 */
export type WorkPoolAgentState = 'running' | 'idle' | 'dead';

/** 池内 keep-alive worker */
export interface WorkPoolAgent {
  /** worker id（子代理任务 id） */
  id: string;
  /** 池内序号 */
  index: number;
  /** 状态 */
  state: WorkPoolAgentState;
  /** 待派发队列 */
  queue: WorkPoolItem[];
  /** 已完成轮数 */
  turns: number;
}

/** 一次批量派发 */
export interface WorkPoolBatch {
  /** 批次 id（<agentId>-b<turn>） */
  id: string;
  /** 承载 worker id */
  agentId: string;
  /** 本批工作项 */
  items: WorkPoolItem[];
  /** 开始时间 */
  startedAt: number;
  /** 状态 */
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  /** 轮产出全文（结算回填） */
  output?: string;
  /** 每项结果（itemId → 结果文本；结算回填） */
  results?: Record<string, string>;
}

/** 池状态快照 */
export interface WorkPoolStatus {
  /** 池名 */
  name: string;
  /** 并发上限 */
  limit: number;
  /** 是否已关闭 */
  closed: boolean;
  /** worker 列表 */
  agents: Array<{
    id: string;
    state: WorkPoolAgentState;
    queued: number;
    turns: number;
    current?: string;
  }>;
  /** 各状态工作项计数 */
  items: Record<WorkPoolItemStatus, number>;
  /** 批次数 */
  batches: number;
}

/** 非消费式批次快照 */
export interface WorkPoolPeekResult {
  batches: Array<{
    id: string;
    agent: string;
    items: string[];
    status: WorkPoolBatch['status'];
    output?: string;
  }>;
  /** 未结算工作项数 */
  pending: number;
}

/** 一批的结算结果 */
export interface WorkPoolBatchOutcome {
  /** 是否成功 */
  ok: boolean;
  /** 该轮产出全文 */
  output: string;
  /** 每项结果（itemId → 结果文本；解析失败时缺省） */
  results: Record<string, string>;
  /** 是否被取消 */
  aborted?: boolean;
  /** 失败原因 */
  error?: string;
}

/** 池事件（卡片/日志出口） */
export interface WorkPoolEvent {
  type: 'spawned' | 'dispatched' | 'queued' | 'batch' | 'drained' | 'closed';
  agentId?: string;
  detail: string;
}

/** 池宿主（worker 生命周期与批量派发的注入面） */
export interface WorkPoolHost {
  /** 当前并发上限（读取实时设置） */
  limit(): number;
  /** 是否新建 agent 模式（每项一个全新 worker；缺省 false 复用） */
  freshAgents?(): boolean;
  /** 创建一个 keep-alive worker（以首条批次消息为初始任务），返回 worker id */
  createWorker(index: number, initialMessage: string): Promise<string>;
  /**
   * 结算某批：`first=true` 表示 worker 刚创建、首轮已在跑（只等结果）；
   * `first=false` 表示向既有 worker 投递 message 后再等结果。
   */
  dispatchBatch(args: {
    workerId: string;
    batchId: string;
    message: string;
    items: readonly { id: string; index: number; text: string }[];
    first: boolean;
  }): Promise<WorkPoolBatchOutcome>;
  /** 取消某 worker（abort 其当前轮并终结） */
  cancelWorker(workerId: string, reason: string): void;
  /** 事件出口（可选） */
  onEvent?(event: WorkPoolEvent): void;
}

/** 池创建选项 */
export interface WorkPoolCreateOptions {
  /** 池名（工具入参；缺省由宿主推导） */
  name: string;
  /** 属主 id（线程 id；用于隔离同名池与结束回收） */
  ownerId: string;
  /** 共享上下文（拼入每批消息头部，可选） */
  context?: string;
  /** 属主中止信号（线程轮中止/结束即关闭池；缺省不绑定） */
  signal?: AbortSignal;
}

/** 构建某批的工作项消息（替代 typed yield 的结果块契约） */
export function buildWorkPoolBatchMessage(args: {
  poolName: string;
  batchId: string;
  context?: string;
  items: readonly { id: string; index: number; text: string }[];
}): string {
  const lines: string[] = [
    `<workpool name="${args.poolName}" batch="${args.batchId}">`,
    'You are a keep-alive worker in a work pool. Complete EACH item below independently.',
    'After finishing, output one result block per item in this EXACT format, and nothing else:',
    '',
    '### ITEM <itemId>',
    '<your result text for this item>',
    '',
  ];
  if (args.context) {
    lines.push('Shared context:', args.context, '');
  }
  lines.push('Items:');
  for (const item of args.items) {
    lines.push(`${item.index}. [${item.id}] ${item.text}`);
  }
  lines.push('</workpool>');
  return lines.join('\n');
}

/**
 * 解析批量结果块：按 `### ITEM <id>` 切分，返回 itemId → 结果文本。
 * 缺失项不写入（调用方按「未产出」处理）；对未闭合块取到下一个块头。
 */
export function parseWorkPoolBatchResults(
  text: string,
  itemIds: readonly string[],
): Record<string, string> {
  const wanted = new Set(itemIds);
  const results: Record<string, string> = {};
  const header = /^\s*#{2,6}\s*ITEM\s+(\S+)\s*$/gim;
  const matches: Array<{ id: string; start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = header.exec(text)) !== null) {
    matches.push({
      id: match[1],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    if (!wanted.has(current.id)) {
      continue;
    }
    const bodyEnd = i + 1 < matches.length ? matches[i + 1].start : text.length;
    const body = text.slice(current.end, bodyEnd).trim();
    if (body) {
      results[current.id] = body;
    }
  }
  return results;
}

/** 工作池 */
export class WorkPool {
  readonly name: string;
  readonly ownerId: string;
  readonly context?: string;
  readonly items: WorkPoolItem[] = [];
  readonly agents: WorkPoolAgent[] = [];
  readonly batches: WorkPoolBatch[] = [];
  closed = false;
  /** 空闲 worker 轮询游标 */
  rrCursor = 0;

  readonly #host: WorkPoolHost;
  #nextSeq = 1;
  #nextAgentIndex = 1;
  #nextBatchSeq = 1;
  #dispatchChain: Promise<void> = Promise.resolve();
  readonly #drainWaiters: Array<() => void> = [];
  readonly #freshQueue: WorkPoolItem[] = [];
  #started = false;
  /** 属主中止信号与监听句柄（close 时解绑，防残留回调） */
  #ownerSignal?: AbortSignal;
  #ownerSignalListener?: () => void;

  constructor(host: WorkPoolHost, options: WorkPoolCreateOptions) {
    this.#host = host;
    this.name = options.name;
    this.ownerId = options.ownerId;
    this.context = options.context;
    // info 属主中止信号绑定：线程轮中止/结束即关闭池，避免 stranded worker 占据全局 provider 槽
    const signal = options.signal;
    if (signal) {
      this.#ownerSignal = signal;
      const onAbort = (): void => {
        this.close();
      };
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
        this.#ownerSignalListener = onAbort;
      }
    }
  }

  /** 并发上限（实时读取宿主设置） */
  limit(): number {
    const configured = this.#host.limit();
    return Number.isFinite(configured) && configured > 0 ? configured : Infinity;
  }

  /** 入队工作项并启动派发；返回新项 id 列表 */
  push(texts: string[]): string[] {
    if (this.closed) {
      throw new Error(`workpool ${this.name} is closed`);
    }
    if (texts.length === 0) {
      return [];
    }
    const queued: WorkPoolItem[] = [];
    for (const text of texts) {
      const seq = this.#nextSeq++;
      const item: WorkPoolItem = {
        id: `${this.name}#${seq}`,
        seq,
        text,
        status: 'queued',
      };
      this.items.push(item);
      queued.push(item);
    }
    this.#started = true;
    for (const item of queued) {
      this.#queueDispatch(item);
    }
    return queued.map((item) => item.id);
  }

  /** 池状态快照 */
  status(): WorkPoolStatus {
    const counts: Record<WorkPoolItemStatus, number> = {
      queued: 0,
      running: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const item of this.items) {
      counts[item.status]++;
    }
    return {
      name: this.name,
      limit: this.limit(),
      closed: this.closed,
      agents: this.agents.map((agent) => ({
        id: agent.id,
        state: agent.state,
        queued: agent.queue.length,
        turns: agent.turns,
        ...(agent.state === 'running' && agent.queue[0]
          ? { current: agent.queue[0].id }
          : {}),
      })),
      items: counts,
      batches: this.batches.length,
    };
  }

  /** 非消费式批次快照 */
  peek(): WorkPoolPeekResult {
    return {
      batches: this.batches.map((batch) => ({
        id: batch.id,
        agent: batch.agentId,
        items: batch.items.map((item) => item.id),
        status: batch.status,
        ...(batch.output !== undefined ? { output: batch.output } : {}),
      })),
      pending: this.items.filter(
        (item) => item.status === 'queued' || item.status === 'running',
      ).length,
    };
  }

  /** 停止接受新工作、取消未派发项、终止运行中 worker；返回被取消项 id */
  close(): { dropped: string[] } {
    // info 幂等关闭：属主信号与显式关闭可能重复触发，二次调用零副作用
    if (this.closed) {
      return { dropped: [] };
    }
    this.closed = true;
    // info 解绑属主中止监听（池已关闭，防监听累积）
    if (this.#ownerSignal && this.#ownerSignalListener) {
      this.#ownerSignal.removeEventListener('abort', this.#ownerSignalListener);
      this.#ownerSignalListener = undefined;
    }
    const dropped: string[] = [];
    for (const item of this.items) {
      if (item.status !== 'queued') {
        continue;
      }
      item.status = 'cancelled';
      dropped.push(item.id);
    }
    // info 终止运行中 worker（abort 当前轮）：其 dispatchBatch 结算为 aborted，项随之 cancelled；
    // info 取消失败不得中断线程中止/删除清理链
    for (const agent of [...this.agents]) {
      if (agent.state === 'running') {
        try {
          this.#host.cancelWorker(agent.id, 'pool closed');
        } catch {
          // info worker 已释放时静默
        }
      }
      agent.state = 'dead';
    }
    for (const agent of this.agents) {
      agent.queue.splice(0);
    }
    this.agents.splice(0);
    this.#freshQueue.splice(0);
    this.#notifyDrained();
    this.#host.onEvent?.({
      type: 'closed',
      detail: `池 ${this.name} 关闭，取消 ${dropped.length} 项`,
    });
    return { dropped };
  }

  /** 等待全部工作项结算（已结算立即返回） */
  async waitForDrain(): Promise<void> {
    if (this.#isDrained()) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.#drainWaiters.push(resolve);
    });
  }

  #isDrained(): boolean {
    return !this.items.some(
      (item) => item.status === 'queued' || item.status === 'running',
    );
  }

  #notifyDrained(): void {
    if (!this.#isDrained()) {
      return;
    }
    for (const waiter of this.#drainWaiters.splice(0)) {
      waiter();
    }
    if (this.#started) {
      this.#host.onEvent?.({
        type: 'drained',
        detail: `池 ${this.name} 已排空（${this.items.length} 项 / ${this.batches.length} 批）`,
      });
    }
  }

  #queueDispatch(item: WorkPoolItem): void {
    this.#dispatchChain = this.#dispatchChain
      .then(() => this.#dispatch(item))
      .catch((error: unknown) => {
        // info 派发失败时，queued 与已置 running 的项都要落 failed；
        // info 否则 running 项会永久占用配额，导致 waitForDrain 永不返回
        if (item.status === 'queued' || item.status === 'running') {
          item.status = this.closed ? 'cancelled' : 'failed';
        }
        this.#host.onEvent?.({
          type: 'batch',
          detail: `[${item.id}] 派发失败: ${error instanceof Error ? error.message : String(error)}`,
        });
        this.#notifyDrained();
      });
  }

  /** 负载近似：队列长度 + 已完成轮数（无上下文 token 可观测时的替代） */
  #agentLoad(agent: WorkPoolAgent): number {
    return agent.queue.length + agent.turns;
  }

  #leastLoadedIdle(): WorkPoolAgent | undefined {
    let selected: WorkPoolAgent | undefined;
    let selectedLoad = Infinity;
    for (const agent of this.agents) {
      if (agent.state !== 'idle') {
        continue;
      }
      const load = this.#agentLoad(agent);
      if (load >= selectedLoad) {
        continue;
      }
      selected = agent;
      selectedLoad = load;
    }
    return selected;
  }

  async #dispatch(item: WorkPoolItem): Promise<void> {
    if (this.closed || item.status !== 'queued') {
      return;
    }
    if (this.#host.freshAgents?.() === true) {
      if (this.agents.length < this.limit()) {
        await this.#spawn(item);
      } else {
        this.#freshQueue.push(item);
        this.#host.onEvent?.({
          type: 'queued',
          detail: `[${item.id}] ${firstLine(item.text)}`,
        });
      }
      return;
    }
    const idle = this.#leastLoadedIdle();
    if (idle) {
      item.agentId = idle.id;
      idle.queue.push(item);
      this.#host.onEvent?.({
        type: 'dispatched',
        agentId: idle.id,
        detail: `[${item.id}] ${firstLine(item.text)}`,
      });
      this.#drain(idle);
      return;
    }
    if (this.agents.length < this.limit()) {
      await this.#spawn(item);
      return;
    }
    const busy = this.#nextBusy();
    if (!busy) {
      await this.#spawn(item);
      return;
    }
    item.agentId = busy.id;
    busy.queue.push(item);
    this.#host.onEvent?.({
      type: 'queued',
      agentId: busy.id,
      detail: `[${item.id}] ${firstLine(item.text)}`,
    });
  }

  async #spawn(item: WorkPoolItem): Promise<void> {
    const index = this.#nextAgentIndex++;
    const batchId = `${this.name}-b${this.#nextBatchSeq++}`;
    const message = this.#batchMessage(batchId, [item]);
    item.status = 'running';
    item.batchId = batchId;
    const id = await this.#host.createWorker(index, message);
    if (this.closed) {
      // info worker 创建期间池已关闭：项不得停留在 running（否则 waitForDrain 永不收敛）
      if (item.status === 'running' || item.status === 'queued') {
        item.status = 'cancelled';
      }
      this.#host.cancelWorker(id, 'pool closed');
      this.#notifyDrained();
      return;
    }
    const agent: WorkPoolAgent = {
      id,
      index,
      state: 'running',
      queue: [],
      turns: 0,
    };
    item.agentId = id;
    this.agents.push(agent);
    const batch: WorkPoolBatch = {
      id: batchId,
      agentId: id,
      items: [item],
      startedAt: Date.now(),
      status: 'running',
    };
    this.batches.push(batch);
    this.#host.onEvent?.({
      type: 'spawned',
      agentId: id,
      detail: `[${item.id}] ${firstLine(item.text)}`,
    });
    void this.#runBatch(agent, batch, [item], message, true);
  }

  #nextBusy(): WorkPoolAgent | undefined {
    if (this.agents.length === 0) {
      return undefined;
    }
    for (let offset = 0; offset < this.agents.length; offset++) {
      const index = (this.rrCursor + offset) % this.agents.length;
      const agent = this.agents[index];
      if (agent?.state === 'running') {
        this.rrCursor = (index + 1) % this.agents.length;
        return agent;
      }
    }
    return undefined;
  }

  /** 构建某批消息（含池名/批 id/共享上下文） */
  #batchMessage(
    batchId: string,
    items: WorkPoolItem[],
  ): string {
    return buildWorkPoolBatchMessage({
      poolName: this.name,
      batchId,
      ...(this.context ? { context: this.context } : {}),
      items: items.map((item, index) => ({
        id: item.id,
        index: index + 1,
        text: item.text,
      })),
    });
  }

  #drain(agent: WorkPoolAgent): void {
    if (agent.queue.length === 0) {
      agent.state = 'idle';
      this.#notifyDrained();
      return;
    }
    const items = agent.queue.splice(0);
    const id = `${this.name}-b${this.#nextBatchSeq++}`;
    const batch: WorkPoolBatch = {
      id,
      agentId: agent.id,
      items,
      startedAt: Date.now(),
      status: 'running',
    };
    for (const item of items) {
      item.status = 'running';
      item.agentId = agent.id;
      item.batchId = batch.id;
    }
    agent.state = 'running';
    this.batches.push(batch);
    const message = this.#batchMessage(batch.id, items);
    this.#host.onEvent?.({
      type: 'batch',
      agentId: agent.id,
      detail: `${batch.id}（${items.length} 项）`,
    });
    void this.#runBatch(agent, batch, items, message, false);
  }

  async #runBatch(
    agent: WorkPoolAgent,
    batch: WorkPoolBatch,
    items: WorkPoolItem[],
    message: string,
    first: boolean,
  ): Promise<void> {
    const outcome = await this.#host.dispatchBatch({
      workerId: agent.id,
      batchId: batch.id,
      message,
      first,
      items: items.map((item, index) => ({
        id: item.id,
        index: index + 1,
        text: item.text,
      })),
    });
    batch.status = outcome.aborted
      ? 'cancelled'
      : outcome.ok
        ? 'completed'
        : 'failed';
    batch.output = outcome.output;
    batch.results = outcome.results;
    for (const item of items) {
      item.status = batch.status === 'completed' ? 'completed' : batch.status;
    }
    agent.turns++;
    if (outcome.ok && !outcome.aborted) {
      if (this.#host.freshAgents?.() === true) {
        // info freshAgents：每批一个新 worker，用后即弃并补派排空队列
        agent.state = 'dead';
        const freshIndex = this.agents.indexOf(agent);
        if (freshIndex !== -1) {
          this.agents.splice(freshIndex, 1);
        }
        const next = this.#freshQueue.shift();
        if (next) {
          this.#queueDispatch(next);
        }
      } else {
        this.#drain(agent);
      }
    } else {
      // info 失败/取消：worker 视为死亡，回收其排队项重新派发
      agent.state = 'dead';
      const stranded = agent.queue.splice(0);
      const index = this.agents.indexOf(agent);
      if (index !== -1) {
        this.agents.splice(index, 1);
      }
      for (const item of stranded) {
        item.agentId = undefined;
        item.batchId = undefined;
        // info 池已关闭/属主中止：stranded 项直接收敛为 cancelled，不得重新入队
        if (this.closed) {
          if (item.status === 'queued' || item.status === 'running') {
            item.status = 'cancelled';
          }
          continue;
        }
        if (item.status === 'queued') {
          this.#queueDispatch(item);
        }
      }
    }
    this.#notifyDrained();
  }
}

/** 文本首行（事件/日志展示） */
function firstLine(text: string): string {
  return text.replace(/\r/g, '').split('\n')[0]?.trim().slice(0, 120) ?? '';
}

/** 池注册表（进程级单例，按池名隔离） */
export class WorkPoolRegistry {
  static #instance: WorkPoolRegistry | undefined;

  /** 取进程级注册表 */
  static global(): WorkPoolRegistry {
    WorkPoolRegistry.#instance ??= new WorkPoolRegistry();
    return WorkPoolRegistry.#instance;
  }

  /** 测试隔离：重置为空表 */
  static resetForTests(): void {
    WorkPoolRegistry.#instance = new WorkPoolRegistry();
  }

  readonly #pools = new Map<string, WorkPool>();

  /** 复合键（属主 + 池名，避免跨线程同名冲突） */
  #key(ownerId: string, name: string): string {
    return `${ownerId}\0${name}`;
  }

  /** 创建具名池（同属主重名抛错） */
  create(host: WorkPoolHost, options: WorkPoolCreateOptions): WorkPool {
    const key = this.#key(options.ownerId, options.name);
    if (this.#pools.has(key)) {
      throw new Error(`workpool "${options.name}" already exists`);
    }
    const pool = new WorkPool(host, options);
    this.#pools.set(key, pool);
    return pool;
  }

  /** 按属主与名取池（不存在返回 undefined） */
  get(ownerId: string, name: string): WorkPool | undefined {
    return this.#pools.get(this.#key(ownerId, name));
  }

  /** 移除某池（close 后清理引用；不重复 close） */
  remove(ownerId: string, name: string): void {
    this.#pools.delete(this.#key(ownerId, name));
  }

  /** 关闭并移除某属主全部池（会话结束/测试） */
  releaseOwner(ownerId: string): void {
    for (const [key, pool] of this.#pools) {
      if (key.startsWith(`${ownerId}\0`)) {
        pool.close();
        this.#pools.delete(key);
      }
    }
  }

  /** 关闭并移除全部池（测试） */
  releaseAll(): void {
    for (const pool of this.#pools.values()) {
      pool.close();
    }
    this.#pools.clear();
  }
}
