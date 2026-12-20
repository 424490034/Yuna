/**
 * toolChoiceQueueCore — 工具选择指令队列纯核心。
 *
 * 口径（指令队列语义等价实现）：
 * - 指令按需产出：nextToolChoice 推进队首生成器，产出一次即进入 in-flight；
 * - 生命周期：resolve 正常消费；reject 由回调决定重排 / 丢弃 / 整段丢弃；
 * - 非强制 pending invoker：预览类动作登记于此，由 resolve/reject 工具自行执行，
 *   队列本身不强制 tool_choice（由上层软工具需求生命周期决定是否升级）；
 * - 纯内存结构，无 IO、无设置读取，供主循环与单测共享。
 */

import { Deque } from '@deepseek-ai/dsh-deque';

/** 单次工具选择值（provider 无关的稳定形状） */
export type ToolChoiceValue = 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };

/** 指令正常解析信息 */
export interface ResolveInfo {
  /** 已下发给模型的工具选择 */
  choice: ToolChoiceValue;
}

/** 指令被拒信息 */
export interface RejectInfo {
  /** 已产出但未成功下发的工具选择 */
  choice: ToolChoiceValue;
  /** 拒绝原因 */
  reason: 'aborted' | 'error' | 'cleared' | 'removed' | 'unavailable' | 'not_invoked';
}

/** 拒绝处置：重排该值 / 丢弃该值 / 丢弃整段序列 */
export type RejectOutcome = 'requeue' | 'drop' | 'drop_sequence';

/** 指令生命周期回调 */
export interface DirectiveCallbacks {
  /** 指令成功下发后触发（带 onInvoked 的指令须先调用目标工具） */
  onResolved?: (info: ResolveInfo) => void;
  /** 指令被拒时触发；返回值决定重排/丢弃 */
  onRejected?: (info: RejectInfo) => RejectOutcome | undefined;
  /** 模型实际调用被强制工具时执行（指令承载真实执行逻辑） */
  onInvoked?: (input: unknown) => Promise<unknown> | unknown;
}

/** 队列指令 */
export interface ToolChoiceDirective {
  /** 逐次产出工具选择 */
  generator: Iterator<ToolChoiceValue>;
  /** 稳定标签（定向移除与调试） */
  label: string;
  /** 生命周期回调 */
  callbacks: DirectiveCallbacks;
  /** 多值序列根（一次重排时保留原序列） */
  sequenceRoot?: ToolChoiceDirective;
}

/** 入队选项 */
export interface PushOptions {
  /** 插入队首而非队尾（缺省 false） */
  now?: boolean;
  /** 稳定标签（缺省 anonymous） */
  label?: string;
  /** 生命周期回调 */
  onResolved?: DirectiveCallbacks['onResolved'];
  onRejected?: DirectiveCallbacks['onRejected'];
  onInvoked?: DirectiveCallbacks['onInvoked'];
}

/** 在途产出（已产出、未 resolve/reject） */
interface InFlight {
  directive: ToolChoiceDirective;
  yielded: ToolChoiceValue;
  invoked: boolean;
}

/** 非强制待执行预览 */
interface PendingInvoker {
  /** 稳定唯一 id */
  id: string;
  /** 产生预览的源工具名（提醒文案用） */
  sourceToolName: string;
  /** resolve/reject 工具执行时调用 */
  onInvoked: (input: unknown) => Promise<unknown> | unknown;
}

/**
 * 单值生成器（一次性指令）
 *
 * @param choice 工具选择值
 */
export function* onceGen(choice: ToolChoiceValue): Generator<ToolChoiceValue, void, unknown> {
  yield choice;
}

/**
 * 工具选择指令队列
 */
export class ToolChoiceQueue {
  /** 待推进指令队列（队首由 activeDirective 持有，便于连续 yield） */
  private queue = new Deque<ToolChoiceDirective>();
  /** 当前队首指令 */
  private activeDirective: ToolChoiceDirective | undefined;
  private inFlight: InFlight | undefined;
  private lastResolvedLabel: string | undefined;
  private pendingInvokers: PendingInvoker[] = [];

  /** 入队单个值 */
  pushOnce(choice: ToolChoiceValue, options?: PushOptions): void {
    this.push(onceGen(choice), options);
  }

  /** 入队一组值（按序产出） */
  pushSequence(choices: ToolChoiceValue[], options?: PushOptions): void {
    this.push(choices, options);
  }

  /**
   * 入队指令
   *
   * @param generator 工具选择生成器
   * @param options 入队选项
   */
  push(generator: Iterable<ToolChoiceValue>, options?: PushOptions): void {
    const directive: ToolChoiceDirective = {
      generator: generator[Symbol.iterator](),
      label: options?.label ?? 'anonymous',
      callbacks: {
        onResolved: options?.onResolved,
        onRejected: options?.onRejected,
        onInvoked: options?.onInvoked,
      },
    };
    if (options?.now) {
      if (this.activeDirective) {
        this.queue.pushFront(this.activeDirective);
      }
      this.activeDirective = directive;
    } else if (!this.activeDirective) {
      this.activeDirective = directive;
    } else {
      this.queue.pushBack(directive);
    }
  }

  /**
   * 推进队首并产出一次工具选择（记入 in-flight）
   *
   * @returns 工具选择值；队列为空时 undefined
   */
  nextToolChoice(): ToolChoiceValue | undefined {
    while (this.activeDirective || this.queue.size > 0) {
      const head = this.activeDirective ?? this.queue.popFront();
      if (!head) {
        return undefined;
      }
      this.activeDirective = head;
      const result = head.generator.next();
      if (result.done) {
        this.activeDirective = undefined;
        continue;
      }
      this.inFlight = { directive: head, yielded: result.value, invoked: false };
      return result.value;
    }
    return undefined;
  }

  /** 在途指令正常完成（带 onInvoked 但未实际调用则按未调用拒绝） */
  resolve(): void {
    const inFlight = this.inFlight;
    if (!inFlight) {
      return;
    }
    if (inFlight.directive.callbacks.onInvoked && !inFlight.invoked) {
      this.reject('not_invoked');
      return;
    }
    this.inFlight = undefined;
    this.lastResolvedLabel = inFlight.directive.label;
    inFlight.directive.callbacks.onResolved?.({ choice: inFlight.yielded });
  }

  /**
   * 拒绝在途指令
   *
   * @param reason 拒绝原因
   */
  reject(reason: RejectInfo['reason']): void {
    const inFlight = this.inFlight;
    this.inFlight = undefined;
    if (!inFlight) {
      return;
    }
    const outcome = inFlight.directive.callbacks.onRejected?.({
      choice: inFlight.yielded,
      reason,
    });
    if (outcome === 'drop_sequence') {
      const root = inFlight.directive.sequenceRoot ?? inFlight.directive;
      this.replaceDirectives(
        this.drainDirectives().filter(
          (directive) => directive !== root && directive.sequenceRoot !== root,
        ),
      );
      return;
    }
    if (outcome === 'requeue') {
      const requeued: ToolChoiceDirective = {
        generator: onceGen(inFlight.yielded),
        label: `${inFlight.directive.label}-requeued`,
        sequenceRoot: inFlight.directive.sequenceRoot ?? inFlight.directive,
        callbacks: {
          onResolved: inFlight.directive.callbacks.onResolved,
          onInvoked: inFlight.directive.callbacks.onInvoked,
          onRejected: inFlight.directive.callbacks.onRejected,
        },
      };
      if (this.activeDirective) {
        this.queue.pushFront(this.activeDirective);
      }
      this.activeDirective = requeued;
    }
  }

  /** 是否存在未 resolve/reject 的在途指令 */
  get hasInFlight(): boolean {
    return this.inFlight !== undefined;
  }

  /** 取在途指令的 onInvoked 处理器，并标记已实际调用 */
  peekInFlightInvoker(): ((input: unknown) => Promise<unknown> | unknown) | undefined {
    const inFlight = this.inFlight;
    const onInvoked = inFlight?.directive.callbacks.onInvoked;
    if (!inFlight || !onInvoked) {
      return undefined;
    }
    return (input: unknown): Promise<unknown> | unknown => {
      inFlight.invoked = true;
      return onInvoked(input);
    };
  }

  /** 登记（同 id 覆盖）非强制待执行预览 */
  registerPendingInvoker(
    id: string,
    sourceToolName: string,
    onInvoked: (input: unknown) => Promise<unknown> | unknown,
  ): void {
    this.removePendingInvoker(id);
    this.pendingInvokers.push({ id, sourceToolName, onInvoked });
  }

  /** 移除指定 id 的待执行预览 */
  removePendingInvoker(id: string): void {
    this.pendingInvokers = this.pendingInvokers.filter((item) => item.id !== id);
  }

  /** 清空全部待执行预览（不触碰硬工具选择指令） */
  clearPendingInvokers(): void {
    this.pendingInvokers = [];
  }

  /** 是否存在待执行预览 */
  get hasPendingInvoker(): boolean {
    return this.pendingInvokers.length > 0;
  }

  /** 取队首（最近登记）待执行预览的处理器 */
  peekPendingInvoker(): ((input: unknown) => Promise<unknown> | unknown) | undefined {
    return this.pendingInvokers[this.pendingInvokers.length - 1]?.onInvoked;
  }

  /** 取队首待执行预览的稳定 id 与源工具名（构造软工具需求用） */
  peekPendingHead(): { id: string; sourceToolName: string } | undefined {
    const head = this.pendingInvokers[this.pendingInvokers.length - 1];
    return head ? { id: head.id, sourceToolName: head.sourceToolName } : undefined;
  }

  /** 按标签移除指令（命中在途则拒绝） */
  removeByLabel(label: string): void {
    if (this.inFlight?.directive.label === label) {
      this.reject('removed');
    }
    this.replaceDirectives(
      this.drainDirectives().filter((directive) => directive.label !== label),
    );
  }

  /** 清空队列并拒绝在途 */
  clear(): void {
    if (this.inFlight) {
      this.reject('cleared');
    }
    this.activeDirective = undefined;
    this.queue.clear();
    this.pendingInvokers = [];
    this.lastResolvedLabel = undefined;
  }

  /** 取最近一次正常完成的标签并清除 */
  consumeLastServedLabel(): string | undefined {
    const label = this.lastResolvedLabel;
    this.lastResolvedLabel = undefined;
    return label;
  }

  /** 当前队列标签快照（测试/调试） */
  inspect(): readonly string[] {
    const directives = this.drainDirectives();
    const labels = directives.map((directive) => directive.label);
    this.replaceDirectives(directives);
    return labels;
  }

  /** 取出当前活动指令与全部排队指令 */
  private drainDirectives(): ToolChoiceDirective[] {
    const directives: ToolChoiceDirective[] = [];
    if (this.activeDirective) {
      directives.push(this.activeDirective);
      this.activeDirective = undefined;
    }
    while (this.queue.size > 0) {
      const directive = this.queue.popFront();
      if (directive) {
        directives.push(directive);
      }
    }
    return directives;
  }

  /** 用给定的有序指令重建队首与等待队列 */
  private replaceDirectives(directives: readonly ToolChoiceDirective[]): void {
    this.activeDirective = directives[0];
    this.queue.clear();
    for (let index = 1; index < directives.length; index += 1) {
      this.queue.pushBack(directives[index]!);
    }
  }
}
