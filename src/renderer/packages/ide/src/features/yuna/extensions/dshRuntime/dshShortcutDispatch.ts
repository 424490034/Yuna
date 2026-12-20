/**
 * dshShortcutDispatch — 快捷键窗口键盘事件派发。
 *
 * 将物理键盘事件转为手势快照：先派发固定命令观察者，再匹配已注册命令，
 * 按输入区域过滤并调用命令 resolve；handled 时阻止默认行为并执行动作。
 */
import type {
  DshShortcutContext,
  DshShortcutFixedCommand,
  DshShortcutFixedInput,
  DshShortcutRegion,
} from './dshShortcutContracts';
import type { DshShortcutStoreState } from './dshShortcutCatalogOps';
import {
  shortcutGestureKey,
  type DshShortcutDispatchIndex,
} from './dshShortcutDispatchIndex';

/** 派发所需共享上下文 */
export interface DshShortcutDispatchContext {
  /** 存储状态 */
  readonly state: DshShortcutStoreState;
  /** 固定输入观察者集合 */
  readonly fixedInputListeners: Set<(input: DshShortcutFixedInput) => void>;
  /** 读取当前预计算派发索引 */
  readonly readIndex: () => DshShortcutDispatchIndex;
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
/** 派发一次固定命令输入（返回是否被消费） */
function dispatchFixedInput(
  fixedCommands: Map<string, DshShortcutFixedCommand>,
  listeners: Set<(input: DshShortcutFixedInput) => void>,
  gesture: ShortcutGestureSnapshot,
  context: DshShortcutContext,
  gestureKey: string,
  index: DshShortcutDispatchIndex,
): boolean {
  if (listeners.size === 0) {
    return false;
  }
  const matched = index.fixed.get(gestureKey);
  if (!matched || matched.length === 0) {
    return false;
  }
  const command = matched[0] as DshShortcutFixedCommand;
  if (!fixedCommands.has(command.id)) {
    return false;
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
  const { state, fixedInputListeners } = context;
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
    const gestureKey = shortcutGestureKey(gesture);
    const index = context.readIndex();
    if (dispatchFixedInput(state.fixedCommands, fixedInputListeners, gesture, eventContext, gestureKey, index)) {
      event.preventDefault();
      return;
    }
    /** 命中命令列表 */
    const matched = index.commands.get(gestureKey) ?? [];
    if (matched.length === 0) {
      return;
    }
    for (const command of matched) {
      if (command.regions && !command.regions.includes(eventContext.region)) {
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
