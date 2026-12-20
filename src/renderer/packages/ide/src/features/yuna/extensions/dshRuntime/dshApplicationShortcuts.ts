/** IDE 应用级快捷键注册：全部命令共享一个窗口键盘适配器。 */

import type {
  DshShortcutBinding,
  DshShortcutCommand,
  DshShortcutPlatform,
  DshShortcutResolution,
  DshShortcutsService,
} from './dshShortcutContracts';
import { getDshShortcutsService } from './dshShortcutsService';

/** 应用级快捷键动作面 */
export interface DshApplicationShortcutActions {
  /** 快速打开是否已打开 */
  canOpenQuickOpen(): boolean;
  /** 打开快速打开或命令模式 */
  openQuickOpen(prefix: '' | '>'): void;
  /** 切换侧栏 */
  toggleSidebar(): void;
  /** 当前布局是否可切换终端 */
  canToggleTerminal(): boolean;
  /** 切换终端 */
  toggleTerminal(): void;
  /** 当前布局是否可切换差异面板 */
  canToggleDiff(): boolean;
  /** 切换差异面板 */
  toggleDiff(): void;
  /** 当前焦点是否允许页面搜索 */
  canOpenSearch(target: Element | null): boolean;
  /** 打开页面搜索 */
  openSearch(): void;
  /** 保存当前文件 */
  saveActiveFile(): void;
  /** 新建会话 */
  newThread(): void;
  /** 上一会话 */
  previousThread(): void;
  /** 下一会话 */
  nextThread(): void;
  /** 会话历史后退 */
  threadBack(): void;
  /** 会话历史前进 */
  threadForward(): void;
  /** 放大界面 */
  zoomIn(): void;
  /** 缩小界面 */
  zoomOut(): void;
  /** 重置界面缩放 */
  zoomReset(): void;
}

/** 所有平台档位都使用同一物理键绑定 */
function defaultsFor(binding: DshShortcutBinding): Record<string, DshShortcutBinding> {
  const platforms: readonly DshShortcutPlatform[] = ['windows', 'macos', 'linux'];
  return Object.fromEntries(platforms.flatMap((item) => [
    [`desktop:${item}`, binding],
    [`web:${item}`, binding],
  ]));
}

/** 注册一组应用级快捷键并返回幂等释放函数 */
export function registerDshApplicationShortcuts(
  actions: DshApplicationShortcutActions | (() => DshApplicationShortcutActions),
  service: DshShortcutsService = getDshShortcutsService(),
): () => void {
  const disposers: (() => void)[] = [];
  /** 读取最新动作面，避免 React 闭包陈旧 */
  const readActions = typeof actions === 'function' ? actions : () => actions;
  /** 注册一个命令；已安装插件占用同一键位时保留其余快捷键 */
  const add = (
    id: string,
    label: string,
    binding: DshShortcutBinding,
    resolve: (
      current: DshApplicationShortcutActions,
      target: Element | null,
    ) => DshShortcutResolution,
  ): void => {
    const command: DshShortcutCommand = {
      id,
      label: () => label,
      aliases: [],
      defaults: defaultsFor(binding),
      regions: ['page', 'editable', 'terminal'],
      modals: [],
      resolve: (context) => resolve(readActions(), context.target),
    };
    try {
      disposers.push(service.register(command));
    } catch (error) {
      console.warn(`[dsh-shortcuts] ${id} 未注册`, error);
    }
  };
  /** 根据布尔许可生成解析结果 */
  const when = (allowed: boolean, run: () => void): DshShortcutResolution => (
    allowed ? { status: 'handled', run } : { status: 'pass' }
  );

  add('yuna.workspace.quick-open', '快速打开', { code: 'KeyP', modifiers: ['primary'] }, (actions) =>
    when(actions.canOpenQuickOpen(), () => actions.openQuickOpen('')),
  );
  add('yuna.workspace.command-palette', '命令面板', { code: 'KeyP', modifiers: ['primary', 'shift'] }, (actions) =>
    when(actions.canOpenQuickOpen(), () => actions.openQuickOpen('>')),
  );
  add('yuna.workspace.toggle-sidebar', '切换侧栏', { code: 'KeyB', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.toggleSidebar() }),
  );
  add('yuna.workspace.toggle-terminal', '切换终端', { code: 'KeyJ', modifiers: ['primary'] }, (actions) =>
    when(actions.canToggleTerminal(), () => actions.toggleTerminal()),
  );
  add('yuna.workspace.toggle-diff', '切换差异面板', { code: 'KeyB', modifiers: ['primary', 'alt'] }, (actions) =>
    when(actions.canToggleDiff(), () => actions.toggleDiff()),
  );
  add('yuna.workspace.search', '页面搜索', { code: 'KeyF', modifiers: ['primary'] }, (actions, target) =>
    when(actions.canOpenSearch(target), () => actions.openSearch()),
  );
  add('yuna.editor.save', '保存文件', { code: 'KeyS', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.saveActiveFile() }),
  );
  add('yuna.thread.new', '新建会话', { code: 'KeyN', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.newThread() }),
  );
  add('yuna.thread.previous', '上一会话', { code: 'BracketLeft', modifiers: ['primary', 'shift'] }, (actions) =>
    ({ status: 'handled', run: () => actions.previousThread() }),
  );
  add('yuna.thread.next', '下一会话', { code: 'BracketRight', modifiers: ['primary', 'shift'] }, (actions) =>
    ({ status: 'handled', run: () => actions.nextThread() }),
  );
  add('yuna.thread.back', '会话历史后退', { code: 'BracketLeft', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.threadBack() }),
  );
  add('yuna.thread.forward', '会话历史前进', { code: 'BracketRight', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.threadForward() }),
  );
  add('yuna.ui.zoom-in', '放大界面', { code: 'Equal', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.zoomIn() }),
  );
  add('yuna.ui.zoom-out', '缩小界面', { code: 'Minus', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.zoomOut() }),
  );
  add('yuna.ui.zoom-reset', '重置界面缩放', { code: 'Digit0', modifiers: ['primary'] }, (actions) =>
    ({ status: 'handled', run: () => actions.zoomReset() }),
  );

  return () => {
    for (const dispose of disposers.reverse()) dispose();
  };
}
