// info ActionRegistry — 泛型 Action 注册中心
// info 提供 registerAction / registerCommand / resolve / execute 等核心方法

import type {
  ActionAvailability,
  ActionAvailabilityInput,
  ActionDescriptor,
  ActionSurface,
  CommandDescriptor,
  ResolvedAction,
} from './actionTypes';

/**
 * 解析 ActionAvailabilityInput 为 ActionAvailability。
 * 布尔值 true 转换为 { visible: true, enabled: true }。
 */
function toActionAvailability(
  input: ActionAvailabilityInput,
): ActionAvailability {
  if (typeof input === 'boolean') {
    return input
      ? { visible: true, enabled: true }
      : { visible: false, enabled: false };
  }
  return input;
}

/**
 * ActionRegistry — 泛型 Action 注册中心。
 *
 * 管理 Action 和 Command 的注册表，支持按 surface 筛选解析、命令执行。
 *
 * @example
 * ```ts
 * const registry = new ActionRegistry<MyContext>();
 * registry.registerCommand({ id: 'doSomething', run: (ctx) => { ... } });
 * registry.registerAction({ id: 'myAction', commandId: 'doSomething', ... });
 * const resolved = registry.resolve(context, 'toolbar');
 * await registry.execute('myAction', context);
 * ```
 */
export class ActionRegistry<TContext> {
  private actions = new Map<string, ActionDescriptor<TContext>>();
  private commands = new Map<string, CommandDescriptor<TContext>>();

  /**
   * 注册一个 Action 描述符。
   * @returns 取消注册的函数
   */
  registerAction(descriptor: ActionDescriptor<TContext>): () => void {
    this.actions.set(descriptor.id, descriptor);
    return () => this.actions.delete(descriptor.id);
  }

  /**
   * 注册一个 Command 描述符。
   * @returns 取消注册的函数
   */
  registerCommand(descriptor: CommandDescriptor<TContext>): () => void {
    this.commands.set(descriptor.id, descriptor);
    return () => this.commands.delete(descriptor.id);
  }

  /**
   * 按 surface 解析所有 Action。
   * 筛选指定 surface 的 action，递归解析 children，计算 availability。
   */
  resolve(
    context: TContext,
    surface?: ActionSurface,
  ): ResolvedAction<TContext>[] {
    const result: ResolvedAction<TContext>[] = [];

    for (const descriptor of this.actions.values()) {
      // info 筛选 surface
      if (surface !== undefined && descriptor.surface !== surface) continue;

      // info 计算 availability
      const availabilityInput = descriptor.availability?.(context);
      const availability =
        availabilityInput !== undefined
          ? toActionAvailability(availabilityInput)
          : { visible: true, enabled: true };

      // info 递归解析 children
      const children = descriptor.children
        ? this.resolveChildren(descriptor.children, context)
        : [];

      result.push({
        id: descriptor.id,
        commandId: descriptor.commandId,
        label:
          typeof descriptor.label === 'function'
            ? descriptor.label(context)
            : descriptor.label,
        icon:
          typeof descriptor.icon === 'function'
            ? descriptor.icon(context)
            : descriptor.icon,
        group: descriptor.group,
        order: descriptor.order,
        surface: descriptor.surface,
        danger: descriptor.danger,
        shortcut: descriptor.shortcut,
        children,
        confirm:
          typeof descriptor.confirm === 'function'
            ? descriptor.confirm(context)
            : descriptor.confirm,
        availability,
      });
    }

    // info 按 order 排序
    result.sort((a, b) => a.order - b.order);

    return result;
  }

  /**
   * 递归解析子 Action。
   */
  private resolveChildren(
    descriptors: ActionDescriptor<TContext>[],
    context: TContext,
  ): ResolvedAction<TContext>[] {
    const result: ResolvedAction<TContext>[] = [];

    for (const descriptor of descriptors) {
      const availabilityInput = descriptor.availability?.(context);
      const availability =
        availabilityInput !== undefined
          ? toActionAvailability(availabilityInput)
          : { visible: true, enabled: true };

      const children = descriptor.children
        ? this.resolveChildren(descriptor.children, context)
        : [];

      result.push({
        id: descriptor.id,
        commandId: descriptor.commandId,
        label:
          typeof descriptor.label === 'function'
            ? descriptor.label(context)
            : descriptor.label,
        icon:
          typeof descriptor.icon === 'function'
            ? descriptor.icon(context)
            : descriptor.icon,
        group: descriptor.group,
        order: descriptor.order,
        surface: descriptor.surface,
        danger: descriptor.danger,
        shortcut: descriptor.shortcut,
        children,
        confirm:
          typeof descriptor.confirm === 'function'
            ? descriptor.confirm(context)
            : descriptor.confirm,
        availability,
      });
    }

    result.sort((a, b) => a.order - b.order);
    return result;
  }

  /**
   * 执行指定 Action ID 对应的 Command。
   * @returns 是否成功执行
   */
  async execute(actionId: string, context: TContext): Promise<boolean> {
    const descriptor = this.actions.get(actionId);
    if (!descriptor?.commandId) return false;

    const command = this.commands.get(descriptor.commandId);
    if (!command) return false;

    // info 检查命令可用性
    if (command.availability) {
      const avail = toActionAvailability(command.availability(context));
      if (!avail.enabled) return false;
    }

    try {
      await command.run(context);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 取消注册指定 ID 的 Action 和 Command。
   */
  unregister(actionId: string): void {
    const descriptor = this.actions.get(actionId);
    if (descriptor?.commandId) {
      this.commands.delete(descriptor.commandId);
    }
    this.actions.delete(actionId);
  }

  /**
   * 清空注册表。
   */
  clear(): void {
    this.actions.clear();
    this.commands.clear();
  }
}
