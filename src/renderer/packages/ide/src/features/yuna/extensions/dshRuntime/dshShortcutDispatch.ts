/**
 * dshShortcutDispatch — 快捷键窗口键盘事件派发。
 *
 * 将物理键盘事件转为手势快照：先派发固定命令观察者，再匹配已注册命令，
 * 按输入区域过滤并调用命令 resolve；handled 时阻止默认行为并执行动作。
 */
import { normalizeDshShortcutBinding } from './dshShortcutBinding';
import type {
  DshNormalizedBinding,
  DshShortcutCommand,
  DshShortcutContext,
  DshShortcutFixedCommand,
  DshShortcutFixedInput,
  DshShortcutPlatform,
  DshShortcutProfile,
  DshShortcutRegion,
} from './dshShortcutContracts';
import {
  collectShortcutConflicts,
  resolveShortcutBinding,
  type DshShortcutStoreState,
} from './dshShortcutCatalogOps';

/** 派发所需共享上下文 */
export interface DshShortcutDispatchContext {
  /** 存储状态 */
  readonly state: DshShortcutStoreState;
  /** 当前平台 */
  readonly platform: DshShortcutPlatform;
  /** 当前档位 */
  readonly profile: DshShortcutProfile;
  /** 固定输入观察者集合 */
  readonly fixedInputListeners: Set<(input: DshShortcutFixedInput) => void>;
}

/** keydown 解析出的手势快照 */
interface ShortcutGestureSnapshot {
  /** 物理键 code */
  code: string;
  /** 控制键 */
  control: boolean;
  /** Alt 键 */
  alt: boolean;
  /** Shift 键 */
  shift: boolean;
  /** Meta 键 */
  meta: boolean;
  /** 是否长按重复 */
  repeat: boolean;
  /** 是否输入法组合中 */
  composing: boolean;
  /** 事件是否已被消费 */
  defaultPrevented: boolean;
}

/** 事件目标归一为元素（非元素返回 null） */
function resolveEventElement(target: EventTarget | null): Element | null {
  if (target === null || typeof target !== 'object') {
    return null;
  }
  return typeof (target as Element).closest === 'function' ? (target as Element) : null;
}

/** 判断目标元素是否处于可编辑区域 */
function isEditableElement(element: Element): boolean {
  if (element.closest('[contenteditable="true"],[contenteditable=""]')) {
    return true;
  }
  /** 目标标签名（大写） */
  const tag = element.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** 推断当前输入区域 */
function detectShortcutRegion(target: Element | null): DshShortcutRegion {
  if (target?.closest('.xterm')) {
    return 'terminal';
  }
  return target && isEditableElement(target) ? 'editable' : 'page';
}

/** 构建输入上下文 */
function buildShortcutContext(target: Element | null): DshShortcutContext {
  return { source: 'keyboard', region: detectShortcutRegion(target), modal: null, target };
}

/** 判断手势是否命中规范化绑定 */
function gestureMatchesBinding(binding: DshNormalizedBinding, gesture: ShortcutGestureSnapshot): boolean {
  if (binding.secondCode !== undefined || binding.code !== gesture.code) {
    return false;
  }
  /** 绑定修饰键集合 */
  const modifiers = new Set(binding.modifiers);
  return (
    modifiers.has('control') === gesture.control
    && modifiers.has('alt') === gesture.alt
    && modifiers.has('shift') === gesture.shift
    && modifiers.has('meta') === gesture.meta
  );
}

/** 派发一次固定命令输入（返回是否被消费） */
function dispatchFixedInput(
  fixedCommands: Map<string, DshShortcutFixedCommand>,
  listeners: Set<(input: DshShortcutFixedInput) => void>,
  gesture: ShortcutGestureSnapshot,
  context: DshShortcutContext,
  platform: DshShortcutPlatform,
): boolean {
  if (listeners.size === 0) {
    return false;
  }
  for (const command of fixedCommands.values()) {
    for (const rawBinding of command.bindings) {
      /** 规范化绑定 */
      const binding = normalizeDshShortcutBinding(rawBinding, platform);
      if (!gestureMatchesBinding(binding, gesture)) {
        continue;
      }
      /** 是否被观察者消费 */
      let consumed = false;
      /** 固定输入事件 */
      const input: DshShortcutFixedInput = {
        type: 'keydown',
        gesture,
        context,
        consume: () => {
          consumed = true;
        },
      };
      for (const listener of [...listeners]) {
        listener(input);
      }
      return consumed;
    }
  }
  return false;
}

/**
 * 创建窗口 keydown 处理器
 *
 * @param context 派发上下文
 * @returns keydown 监听器
 */
export function createShortcutKeydownHandler(
  context: DshShortcutDispatchContext,
): (event: KeyboardEvent) => void {
  /** 存储状态 */
  const { state, platform, profile, fixedInputListeners } = context;
  return (event: KeyboardEvent): void => {
    if (event.isComposing || event.defaultPrevented) {
      return;
    }
    /** 事件目标元素 */
    const target = resolveEventElement(event.target);
    /** 输入上下文 */
    const eventContext = buildShortcutContext(target);
    /** 手势快照 */
    const gesture: ShortcutGestureSnapshot = {
      code: event.code,
      control: event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      meta: event.metaKey,
      repeat: event.repeat,
      composing: event.isComposing,
      defaultPrevented: event.defaultPrevented,
    };
    if (dispatchFixedInput(state.fixedCommands, fixedInputListeners, gesture, eventContext, platform)) {
      event.preventDefault();
      return;
    }
    /** 命中命令列表 */
    const matched: DshShortcutCommand[] = [];
    for (const command of state.commands.values()) {
      if (command.regions && !command.regions.includes(eventContext.region)) {
        continue;
      }
      /** 当前命令绑定 */
      const binding = resolveShortcutBinding(state, command, profile, platform);
      if (binding !== null && gestureMatchesBinding(binding, gesture)) {
        matched.push(command);
      }
    }
    if (matched.length === 0) {
      return;
    }
    /** 冲突表（冲突条目不可执行） */
    const conflicts = collectShortcutConflicts(state, profile, platform);
    for (const command of matched) {
      if ((conflicts.get(command.id) ?? []).length > 0) {
        continue;
      }
      try {
        /** 命令解析结果 */
        const resolution = command.resolve(eventContext);
        if (resolution.status !== 'handled') {
          continue;
        }
        event.preventDefault();
        resolution.run();
      } catch (error) {
        console.warn(`[dsh-shortcuts] 命令 ${command.id} 执行失败`, error);
      }
      break;
    }
  };
}
