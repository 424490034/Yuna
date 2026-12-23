/**
 * Composer 斜杠菜单扩展动作
 *
 * 口径：
 * - 客户端动作命令在本窗口内执行（打开设置页 / 切换计划模式），不发给模型；
 * - MCP 提示模板与资源由 here 注入的取回器按需读取，失败交由选择处提示；
 * - 输入区挂载即拉取一次 MCP 资产，避免每轮按键都发请求。
 */
import { useCallback } from 'react';
import type { ComposerMode } from '../menus/ComposerPlusMenu';
import type { ComposerClientCommandAction } from '../../utils/composerClientCommands';
import type { SlashMenuEntry } from '../../utils/composerSlashCommands';
import {
  useComposerMcpAssets,
  type ComposerMcpAssetSelection,
} from './useComposerMcpAssets';

/** 入参 */
export interface UseComposerSlashExtrasParams {
  /** 当前输入模式 */
  composerMode: ComposerMode;
  /** 模式切换回调（计划模式切换用） */
  onSelectMode?: (mode: ComposerMode) => void;
}

/** 输出 */
export interface UseComposerSlashExtrasResult {
  /** MCP 提示模板/资源菜单条目 */
  mcpEntries: SlashMenuEntry[];
  /** 执行客户端动作命令 */
  runClientCommand: (action: ComposerClientCommandAction) => void;
  /** 取回 MCP 内容（失败返回 null）；tokens 为命令名后的位置参数 */
  resolveMcpAsset: (selection: ComposerMcpAssetSelection, tokens?: readonly string[]) => Promise<string | null>;
}

/**
 * 组装斜杠菜单扩展动作
 *
 * @param params 当前模式与模式切换回调
 * @returns 菜单条目与动作回调
 */
export function useComposerSlashExtras(
  params: UseComposerSlashExtrasParams
): UseComposerSlashExtrasResult {
  const mcpAssets = useComposerMcpAssets(true);
  const { composerMode, onSelectMode } = params;

  /** 客户端动作：设置页/后台任务走窗口事件，计划模式走输入区回调 */
  const runClientCommand = useCallback(
    (action: ComposerClientCommandAction) => {
      if (action.kind === 'open-settings') {
        window.dispatchEvent(
          new CustomEvent('yuna-shell:openSettings', { detail: { nav: action.nav } })
        );
        return;
      }
      // info /model /switch：打开当前窗口的模型选择面板
      if (action.kind === 'open-model-picker') {
        window.dispatchEvent(new CustomEvent('yuna-shell:openModelPicker'));
        return;
      }
      // info /jobs：打开后台任务抽屉（可带线程）
      if (action.kind === 'open-jobs') {
        window.dispatchEvent(
          new CustomEvent('yuna-shell:openAsyncJobs', {
            detail: action.threadId ? { threadId: action.threadId } : {},
          })
        );
        return;
      }
      onSelectMode?.(composerMode === 'plan' ? 'agent' : 'plan');
    },
    [composerMode, onSelectMode]
  );

  /** 取回 MCP 提示模板/资源内容 */
  const resolveMcpAsset = useCallback(
    (selection: ComposerMcpAssetSelection, tokens: readonly string[] = []): Promise<string | null> =>
      mcpAssets.resolveAsset(selection, tokens),
    [mcpAssets]
  );

  return { mcpEntries: mcpAssets.entries, runClientCommand, resolveMcpAsset };
}
