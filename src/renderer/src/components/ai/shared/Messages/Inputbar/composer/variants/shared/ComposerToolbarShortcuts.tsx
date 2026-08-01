// info Composer 工具栏快捷方式组件
// info 用户可自定义的持久化工具快捷方式栏，供 Composer 变体共享
// info 基于 Cherry Studio ComposerToolbarShortcuts.tsx 设计迁移

import { Button, Popover, Switch, Tooltip } from 'antd';
import type React from 'react';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MenuOutlined,
  UndoOutlined,
} from '@ant-design/icons';

// info ComposerToolbarShortcuts 属性
export interface ComposerToolbarShortcutsProps {
  scope: 'chat' | 'agent';
  pinnedIds: readonly string[];
  onPinnedIdsChange: (next: string[]) => void;
  onResetPinnedIds: () => void;
  isDefault: boolean;
  customTools?: readonly ComposerToolbarCustomTool[];
  customizeOpen: boolean;
  onCustomizeOpenChange: (open: boolean) => void;
  isModelUnavailable?: boolean;
  inputAdapter?: QuickPanelInputAdapter;
  unifiedPanelControl?: ComposerUnifiedPanelControl;
}

// info 变体提供的自定义工具（不依赖 Launcher 注册）
export interface ComposerToolbarCustomTool {
  id: string;
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  customizePlacement?: 'leading';
  requiresPanel?: boolean;
  availableWithoutModel?: boolean;
  onSelect: (args: {
    inputAdapter?: QuickPanelInputAdapter;
    unifiedPanelControl?: ComposerUnifiedPanelControl;
  }) => void;
}

// info 快捷方式候选项
interface ShortcutCandidate {
  id: string;
  label: React.ReactNode | string;
  icon: React.ReactNode;
  customizePlacement?: 'leading';
  active: boolean;
  disabled: boolean;
  disabledReason?: React.ReactNode | string;
  tooltip?: React.ReactNode | string;
  haspopup?: 'menu' | 'dialog';
  toggle: boolean;
  resolved: boolean;
  availableWithoutModel?: boolean;
  select: () => void;
}

// info 自定义行
interface CustomizeRow {
  id: string;
  candidate?: ShortcutCandidate;
}

// info 自定义排序状态
interface CustomizeOrderState {
  preferredOrder: string[];
  syncedPinnedIds: readonly string[];
  pendingPinnedIds: readonly string[] | null;
}

// info 输入适配器
interface QuickPanelInputAdapter {
  focus: () => void;
}

// info 统一面板控制
interface ComposerUnifiedPanelControl {
  available: boolean;
  open: (options: { launcherId: string; searchText?: string }) => void;
}

// info Launcher 接口
interface ComposerToolLauncher {
  id: string;
  kind: string;
  label: React.ReactNode | string;
  icon: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  disabledReason?: React.ReactNode | string;
  tooltip?: React.ReactNode | string;
  sources: readonly string[];
}

// info 工具栏清单接口
interface ComposerToolbarManifest {
  id: string;
  kind: string;
  label: string;
  icon: React.ReactNode;
  order: number;
}

// info 检查两个数组是否顺序相同
const haveSameOrder = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((id, index) => id === right[index]);

// info 调停自定义排序
const reconcileCustomizeOrder = (
  preferredOrder: readonly string[],
  pinnedIds: readonly string[],
  candidateIds: readonly string[],
  leadingCandidateIds: readonly string[],
): string[] => {
  const availableIds = new Set([...pinnedIds, ...candidateIds]);
  const nextOrder: string[] = [];
  const seenIds = new Set<string>();

  for (const id of [...preferredOrder, ...leadingCandidateIds, ...pinnedIds, ...candidateIds]) {
    if (availableIds.has(id) && !seenIds.has(id)) {
      seenIds.add(id);
      nextOrder.push(id);
    }
  }

  return nextOrder;
};

// info 获取指定作用域的工具栏清单
// info TODO: 从 toolRuntime/toolbarManifests 导入真实的 getComposerToolbarManifestsForScope
const getComposerToolbarManifestsForScope = (
  _scope: 'chat' | 'agent',
  _t: (key: string) => string,
): ComposerToolbarManifest[] => {
  // info TODO: 接入真实的工具栏清单
  return [];
};

// info 获取 Launcher 列表
// info TODO: 从 ComposerToolRuntime 导入真实的 useComposerToolLauncherController
const getLaunchersMock = (_source: string): ComposerToolLauncher[] => {
  return [];
};

// info 分发 Launcher
// info TODO: 从 ComposerToolRuntime 导入真实的 dispatchLauncher
const dispatchLauncherMock = (_launcher: ComposerToolLauncher, _options: Record<string, unknown>): void => {
  // info TODO: 实现真实的 Launcher 分发
};

// info 用户可自定义的持久化工具快捷方式栏
export const ComposerToolbarShortcuts: React.FC<ComposerToolbarShortcutsProps> = ({
  scope,
  pinnedIds,
  onPinnedIdsChange,
  onResetPinnedIds,
  isDefault,
  customTools,
  customizeOpen,
  onCustomizeOpenChange,
  isModelUnavailable,
  inputAdapter,
  unifiedPanelControl,
}) => {
  const { t } = useTranslation();
  const panelUnavailable = !unifiedPanelControl?.available;
  const toolbarManifests = useMemo(() => getComposerToolbarManifestsForScope(scope, t), [scope, t]);
  const toolbarManifestById = useMemo(
    () => new Map(toolbarManifests.map((manifest) => [manifest.id, manifest])),
    [toolbarManifests],
  );

  // info TODO: 接入真实的 Launcher 控制器
  const toolbarLaunchers = useMemo<ComposerToolLauncher[]>(() => getLaunchersMock('popover'), []);

  // info 保持最后解析的图标（避免 Launcher 切换时闪烁）
  const lastResolvedIconById = useRef<Map<string, React.ReactNode>>(new Map());

  useLayoutEffect(() => {
    for (const launcher of toolbarLaunchers) {
      if (toolbarManifestById.has(launcher.id)) {
        lastResolvedIconById.current.set(launcher.id, launcher.icon);
      }
    }
  }, [toolbarLaunchers, toolbarManifestById]);

  // info 构建候选项列表
  const candidates = useMemo<ShortcutCandidate[]>(() => {
    const manifestCandidates = toolbarManifests.map((manifest): ShortcutCandidate => {
      const opensPanel = manifest.kind === 'group' || manifest.kind === 'panel';
      return {
        id: manifest.id,
        label: manifest.label,
        icon: lastResolvedIconById.current.get(manifest.id) ?? manifest.icon,
        active: false,
        disabled: true,
        haspopup: opensPanel ? 'menu' : manifest.kind === 'dialog' ? 'dialog' : undefined,
        toggle: manifest.kind === 'command',
        resolved: false,
        select: () => undefined,
      };
    });

    const launcherCandidates = toolbarLaunchers.map((launcher): ShortcutCandidate => {
      const manifest = toolbarManifestById.get(launcher.id);
      const kind = manifest?.kind ?? launcher.kind;
      const opensPanel = kind === 'group' || kind === 'panel';
      const label = manifest?.label ?? launcher.label;
      return {
        id: launcher.id,
        label,
        icon: launcher.icon,
        active: Boolean(launcher.active),
        disabled: Boolean(launcher.disabled) || (opensPanel && panelUnavailable),
        disabledReason: launcher.disabledReason,
        tooltip: launcher.tooltip,
        haspopup: opensPanel ? 'menu' : kind === 'dialog' ? 'dialog' : undefined,
        toggle: kind === 'command',
        resolved: true,
        select: opensPanel
          ? () =>
              unifiedPanelControl?.open({
                launcherId: launcher.id,
                searchText: typeof label === 'string' ? label : undefined,
              })
          : () => dispatchLauncherMock(launcher, { source: 'popover', inputAdapter }),
      };
    });

    const customCandidates = (customTools ?? []).map((tool): ShortcutCandidate => {
      const requiresPanel = tool.requiresPanel ?? true;
      return {
        id: tool.id,
        label: tool.label,
        icon: tool.icon,
        customizePlacement: tool.customizePlacement,
        active: false,
        disabled: Boolean(tool.disabled) || (requiresPanel && panelUnavailable),
        haspopup: requiresPanel ? 'menu' : undefined,
        toggle: false,
        resolved: true,
        availableWithoutModel: tool.availableWithoutModel,
        select: () => tool.onSelect({ inputAdapter, unifiedPanelControl }),
      };
    });

    const candidateById = new Map<string, ShortcutCandidate>();
    const candidateOrder: string[] = [];
    for (const candidate of [...manifestCandidates, ...customCandidates, ...launcherCandidates]) {
      if (!candidateById.has(candidate.id)) candidateOrder.push(candidate.id);
      candidateById.set(candidate.id, candidate);
    }
    return candidateOrder.map((id) => candidateById.get(id)!);
  }, [
    customTools,
    inputAdapter,
    panelUnavailable,
    toolbarLaunchers,
    toolbarManifestById,
    toolbarManifests,
    unifiedPanelControl,
  ]);

  const candidateById = useMemo(
    () => new Map(candidates.map((candidate) => [candidate.id, candidate])),
    [candidates],
  );

  // info 固定行
  const pinnedRows = useMemo<CustomizeRow[]>(
    () => pinnedIds.map((id) => ({ id, candidate: candidateById.get(id) })),
    [candidateById, pinnedIds],
  );
  const visiblePinnedRows = useMemo(() => pinnedRows.filter((row) => row.candidate), [pinnedRows]);
  const pinnedIdSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const candidateIds = useMemo(() => candidates.map((candidate) => candidate.id), [candidates]);
  const leadingCandidateIds = useMemo(
    () =>
      candidates
        .filter((candidate) => candidate.customizePlacement === 'leading')
        .map((candidate) => candidate.id),
    [candidates],
  );

  // info 自定义排序状态
  const [customizeOrderState, setCustomizeOrderState] = useState<CustomizeOrderState>(() => ({
    preferredOrder: [],
    syncedPinnedIds: pinnedIds,
    pendingPinnedIds: null,
  }));

  if (!haveSameOrder(customizeOrderState.syncedPinnedIds, pinnedIds)) {
    const isLocalPreferenceUpdate =
      customizeOrderState.pendingPinnedIds !== null &&
      haveSameOrder(customizeOrderState.pendingPinnedIds, pinnedIds);

    setCustomizeOrderState({
      preferredOrder: isLocalPreferenceUpdate ? customizeOrderState.preferredOrder : [],
      syncedPinnedIds: pinnedIds,
      pendingPinnedIds: null,
    });
  }

  const customizeOrderIds = useMemo(
    () =>
      reconcileCustomizeOrder(
        customizeOrderState.preferredOrder,
        pinnedIds,
        candidateIds,
        leadingCandidateIds,
      ),
    [candidateIds, customizeOrderState.preferredOrder, leadingCandidateIds, pinnedIds],
  );

  const customizeRows = useMemo<CustomizeRow[]>(
    () => customizeOrderIds.map((id) => ({ id, candidate: candidateById.get(id) })),
    [candidateById, customizeOrderIds],
  );
  const visibleCustomizeRows = useMemo(
    () => customizeRows.filter((row) => row.candidate),
    [customizeRows],
  );

  const customizeLabel = t('chat.input.toolbar.customize');
  const customizeTitleId = useId();

  // info 请求更新固定工具 ID 列表
  const requestPinnedIdsChange = useCallback(
    (nextPinnedIds: string[]) => {
      setCustomizeOrderState((current) => ({ ...current, pendingPinnedIds: nextPinnedIds }));
      onPinnedIdsChange(nextPinnedIds);
    },
    [onPinnedIdsChange],
  );

  // info 切换固定状态
  const togglePinned = useCallback(
    (id: string, checked: boolean) => {
      const nextPinnedIdSet = new Set(pinnedIds);
      if (checked) {
        nextPinnedIdSet.add(id);
      } else {
        nextPinnedIdSet.delete(id);
      }
      requestPinnedIdsChange(
        customizeOrderIds.filter((candidateId) => nextPinnedIdSet.has(candidateId)),
      );
    },
    [customizeOrderIds, pinnedIds, requestPinnedIdsChange],
  );

  // info 重置固定工具
  const resetPinnedIds = useCallback(() => {
    setCustomizeOrderState({ preferredOrder: [], syncedPinnedIds: pinnedIds, pendingPinnedIds: null });
    onResetPinnedIds();
  }, [onResetPinnedIds, pinnedIds]);

  // info 显示模型必选提示
  // info TODO: 接入真实的 toast 错误提示
  const showModelRequiredToast = useCallback(() => {
    // info TODO: toast.error(t('code.model_required'))
  }, []);

  // info 自定义面板内容
  const customizeContent = useMemo(
    () => (
      <div className="w-64 p-1.5">
        <div id={customizeTitleId} className="px-2 py-1 font-medium text-sm">
          {customizeLabel}
        </div>
        <div className="max-h-80 overflow-y-auto">
          {visibleCustomizeRows.map((row) => {
            const candidate = row.candidate;
            if (!candidate) return null;
            const label = typeof candidate.label === 'string' ? candidate.label : undefined;
            return (
              <div
                key={row.id}
                className="flex h-8 items-center gap-1.5 rounded-md px-1.5 hover:bg-gray-100"
              >
                <span className="flex size-5 shrink-0 cursor-grab items-center justify-center text-gray-400">
                  <MenuOutlined className="text-xs" />
                </span>
                <span className="flex size-5 shrink-0 items-center justify-center text-gray-500">
                  {candidate.icon}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{candidate.label}</span>
                <Switch
                  size="small"
                  checked={pinnedIdSet.has(row.id)}
                  aria-label={label}
                  onChange={(checked) => togglePinned(row.id, checked)}
                />
              </div>
            );
          })}
        </div>
        <div className="mx-1.5 mt-1 border-t pt-1">
          <Button
            type="text"
            size="small"
            className="h-7 w-full justify-start px-1.5 text-gray-500 text-sm hover:text-gray-900"
            disabled={isDefault}
            onClick={resetPinnedIds}
            icon={<UndoOutlined className="text-xs" />}
          >
            {t('chat.input.toolbar.restore_default')}
          </Button>
        </div>
      </div>
    ),
    [
      customizeLabel,
      customizeTitleId,
      isDefault,
      pinnedIdSet,
      resetPinnedIds,
      t,
      togglePinned,
      visibleCustomizeRows,
    ],
  );

  return (
    <Popover
      open={customizeOpen}
      onOpenChange={onCustomizeOpenChange}
      placement="topLeft"
      content={customizeContent}
      trigger="click"
    >
      <div className="flex min-h-8 shrink-0 items-center gap-1.5">
        {visiblePinnedRows.map(({ candidate }) => {
          const shortcut = candidate!;
          const blockedByMissingModel = isModelUnavailable && !shortcut.availableWithoutModel;
          const tooltip =
            shortcut.disabled && shortcut.disabledReason
              ? shortcut.disabledReason
              : (shortcut.tooltip ?? shortcut.label);
          return (
            <Tooltip
              key={shortcut.id}
              title={blockedByMissingModel ? undefined : tooltip}
              placement="top"
            >
              <Button
                type="text"
                size="small"
                className={
                  shortcut.active ? 'bg-gray-200' : ''
                }
                aria-label={typeof shortcut.label === 'string' ? shortcut.label : undefined}
                disabled={!blockedByMissingModel && shortcut.disabled}
                onClick={blockedByMissingModel ? showModelRequiredToast : shortcut.select}
                icon={shortcut.icon as React.ReactNode}
              />
            </Tooltip>
          );
        })}
      </div>
    </Popover>
  );
};