/** DSH input-trigger 的全局 source 注册表和 retained session controller 归属。 */
import { dshRetainedSessionService } from '../sessions/dshRetainedSessionService';
import type { DshAgentContext, DshSessionBinding } from '../sessions/dshSessionScopeTypes';
import { DshInputTriggerController, type DshTriggerSourceRoster } from './dshInputTriggerController';
import type { DshInputTriggerExecutor } from './dshInputTriggerExecution';
import type { InputTriggerSource } from './dshInputTriggerTypes';

/** 一个 generation 绑定的 controller 与当前 Composer 编辑能力。 */
interface SessionControllerRecord {
  readonly sessionId: string;
  readonly controller: DshInputTriggerController;
  executor?: DshInputTriggerExecutor;
}
/** 宿主 Composer 订阅 source roster 变化的监听器。 */
type RosterListener = () => void;

/** 校验任意上下文就是当前 retained generation 的精确 scope。 */
function resolveRetainedBinding(scope: object): DshSessionBinding {
  const session = dshRetainedSessionService.sessionOf(scope as unknown as DshAgentContext);
  const sessionId = dshRetainedSessionService.scopeOf(scope as unknown as DshAgentContext);
  const binding = sessionId === undefined ? undefined : dshRetainedSessionService.binding(sessionId);
  if (session === undefined || binding === undefined || binding.session !== session || binding.ctx !== scope) {
    throw new Error('slash.sessionOf requires a retained Session scope');
  }
  return binding;
}

/** DSH `ctx.inputTriggers` 的宿主实现，负责排序、controller 生命周期与编辑口绑定。 */
export class DshInputTriggerService {
  /** 按注册顺序保存 source；菜单组和键盘轮询都依赖此顺序。 */
  private readonly registered: InputTriggerSource[] = [];
  /** controller 只跟 retained generation 绑定，退休回调会同步移除。 */
  private readonly controllers = new Map<DshSessionBinding, SessionControllerRecord>();
  /** roster 变化观察者；Composer 用其同步插件菜单。 */
  private readonly rosterListeners = new Set<RosterListener>();

  /** 注册 source；同一 trigger/name 重复注册必须抛错。 */
  registerSource(source: InputTriggerSource): () => void {
    if (this.registered.some(item => item.trigger === source.trigger && item.name === source.name)) {
      throw new Error(`slash source "${source.trigger}${source.name}" is already registered`);
    }
    this.registered.push(source);
    this.notifyAdded(source);
    let disposed = false;
    return (): void => {
      if (disposed) return;
      disposed = true;
      const index = this.registered.indexOf(source);
      if (index < 0) return;
      this.registered.splice(index, 1);
      for (const record of this.liveRecords()) record.controller.sourceRemoved(source);
      this.notifyRoster();
    };
  }

  /** 官方公开面：解析精确 retained scope 的懒 controller，并随 generation 自动退休。 */
  sessionOf(scope: object): DshInputTriggerController {
    const binding = resolveRetainedBinding(scope);
    const existing = this.controllers.get(binding);
    if (existing !== undefined) return existing.controller;
    const sessionId = binding.sessionId;
    const record: SessionControllerRecord = {
      sessionId,
      controller: new DshInputTriggerController({
        sessionId,
        roster: this.roster(),
        getExecutor: () => this.controllers.get(binding)?.executor,
      }),
    };
    this.controllers.set(binding, record);
    this.retireWithBinding(binding, record);
    this.notifyRoster();
    return record.controller;
  }

  /** Composer 将真实 DOM 编辑能力挂到 generation；卸载时只清除自己绑定的实例。 */
  bindExecutor(scope: object, executor: DshInputTriggerExecutor): () => void {
    const binding = resolveRetainedBinding(scope);
    this.sessionOf(scope);
    const record = this.controllers.get(binding) as SessionControllerRecord;
    record.executor = executor;
    let disposed = false;
    return (): void => {
      if (disposed) return;
      disposed = true;
      if (this.controllers.get(binding) === record && record.executor === executor) record.executor = undefined;
    };
  }

  /** 返回 source 的注册顺序快照。 */
  sources(): readonly InputTriggerSource[] { return [...this.registered]; }

  /** 订阅 source 增删；返回退订函数。 */
  subscribeRoster(listener: RosterListener): () => void {
    this.rosterListeners.add(listener);
    return (): void => { this.rosterListeners.delete(listener); };
  }

  /** 构造 controller 使用的只读 roster；按 order 稳定排序。 */
  private roster(): DshTriggerSourceRoster {
    return {
      sources: trigger => this.registered.filter(source => source.trigger === trigger)
        .sort((left, right) => (left.order ?? 0) - (right.order ?? 0)),
      all: () => this.registered,
    };
  }

  /** source 注册后通知存活 generation；单个插件故障不阻断其余监听者。 */
  private notifyAdded(source: InputTriggerSource): void {
    for (const record of this.liveRecords()) {
      try { record.controller.sourceAdded(source); }
      catch (error) { console.error(`[ui-input-trigger] source "${source.trigger}${source.name}" late-registration setup failed:`, error); }
    }
    this.notifyRoster();
  }

  /** controller 退休时释放菜单、候选请求和 lexicon 订阅。 */
  private retireWithBinding(binding: DshSessionBinding, record: SessionControllerRecord): void {
    let off = (): void => {};
    off = dshRetainedSessionService.subscribeRetirement(record.sessionId, retired => {
      if (retired !== binding) return;
      record.controller.dispose();
      record.executor = undefined;
      this.controllers.delete(binding);
      off();
    });
  }

  /** 读取当前存活的 generation controller 快照。 */
  private liveRecords(): readonly SessionControllerRecord[] { return [...this.controllers.values()]; }

  /** 通知宿主刷新插件 source 菜单。 */
  private notifyRoster(): void {
    for (const listener of [...this.rosterListeners]) {
      try { listener(); } catch (error) { console.error('[ui-input-trigger] roster listener failed:', error); }
    }
  }
}

/** IDE 渲染层共享的唯一 input-trigger service。 */
export const dshInputTriggerService = new DshInputTriggerService();
