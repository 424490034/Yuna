// info Composer 工具栏快捷方式组件
// info 用户可自定义的持久化工具快捷方式栏，供 Composer 变体共享

import { Button, Popover, Switch, Tooltip } from 'antd';
import type React from 'react';
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MenuOutlined,
  SettingOutlined,
  UndoOutlined,
} from '@ant-design/icons';

import {
  useComposerToolLauncherController,
  useComposerToolLauncherVersion,
} from '../../ComposerToolRuntime';
import { getComposerToolbarManifestsForScope } from '../../toolRuntime/toolbarManifests';
import type { QuickPanelInputAdapter } from '../../quickPanel/types';
import { toast } from '../../adapter/toast';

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

// info 统一面板控制
interface ComposerUnifiedPanelControl {
  available: boolean;
  open: (options: { launcherId: string; searchText?: string }) => void;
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
  const { getLaunchers, dispatchLauncher } = useComposerToolLauncherController();
  const toolLaunchersVersion = useComposerToolLauncherVersion();
  const panelUnavailable = !unifiedPanelControl?.available;
  const toolbarManifests = useMemo(() => getComposerToolbarManifestsForScope(scope), [scope]);
  const toolbarManifestById = useMemo(
    () => new Map(toolbarManifests.map((manifest) => [manifest.id, manifest])),
    [toolbarManifests],
  );

  const toolbarLaunchers = useMemo(() => {
    void toolLaunchersVersion;
    return getLaunchers('popover');
  }, [getLaunchers, toolLaunchersVersion]);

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
          : () => dispatchLauncher(launcher, { source: 'popover', inputAdapter }),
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
    dispatchLauncher,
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

  // info 工具栏固定行的固定候选顺序:leading 项优先,其余按候选顺序
  // info 与自定义面板顺序(pinnedIds 插入序)解耦,保证开启项位置稳定不随开关重排
  const orderedCandidateIds = useMemo(
    () => [
      ...leadingCandidateIds,
      ...candidateIds.filter((id) => !leadingCandidateIds.includes(id)),
    ],
    [candidateIds, leadingCandidateIds],
  );

  // info 固定行:按候选顺序固定排序,开启项位置稳定不随开关重排
  const pinnedRows = useMemo<CustomizeRow[]>(
    () =>
      orderedCandidateIds
        .filter((id) => pinnedIdSet.has(id))
        .map((id) => ({ id, candidate: candidateById.get(id) })),
    [candidateById, orderedCandidateIds, pinnedIdSet],
  );
  const visiblePinnedRows = useMemo(() => pinnedRows.filter((row) => row.candidate), [pinnedRows]);

  const customizeRows = useMemo<CustomizeRow[]>(
    () => customizeOrderIds.map((id) => ({ id, candidate: candidateById.get(id) })),
    [candidateById, customizeOrderIds],
  );
  const visibleCustomizeRows = useMemo(
    () => customizeRows.filter((row) => row.candidate),
    [customizeRows],
  );

  const customizeLabel = '自定义工具栏';
  const customizeTitleId = useId();

  // info 请求更新固定工具 ID 列表
  const requestPinnedIdsChange = useCallback(
    (nextPinnedIds: string[]) => {
      setCustomizeOrderState((current) => ({ ...current, pendingPinnedIds: nextPinnedIds }));
      onPinnedIdsChange(nextPinnedIds);
    },
    [onPinnedIdsChange],
  );

  // info 切换固定状态:按固定候选顺序生成新列表,位置稳定不重排
  const togglePinned = useCallback(
    (id: string, checked: boolean) => {
      const nextPinnedIdSet = new Set(pinnedIds);
      if (checked) {
        nextPinnedIdSet.add(id);
      } else {
        nextPinnedIdSet.delete(id);
      }
      requestPinnedIdsChange(
        orderedCandidateIds.filter((candidateId) => nextPinnedIdSet.has(candidateId)),
      );
    },
    [orderedCandidateIds, pinnedIds, requestPinnedIdsChange],
  );

  // info 重置固定工具
  const resetPinnedIds = useCallback(() => {
    setCustomizeOrderState({ preferredOrder: [], syncedPinnedIds: pinnedIds, pendingPinnedIds: null });
    onResetPinnedIds();
  }, [onResetPinnedIds, pinnedIds]);

  // info 显示模型必选提示
  const showModelRequiredToast = useCallback(() => {
    toast.error('请先选择模型');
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
                className="flex h-8 items-center gap-1.5 rounded-md px-1.5 hover:bg-[var(--ant-color-bg-text-hover)]"
              >
                <span className="flex size-5 shrink-0 cursor-grab items-center justify-center text-[var(--ant-color-text-quaternary)]">
                  <MenuOutlined className="text-xs" />
                </span>
                <span className="flex size-5 shrink-0 items-center justify-center text-[var(--ant-color-text-secondary)]">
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
        <div className="mx-1.5 mt-1 border-t border-[var(--ant-color-border-secondary)] pt-1">
          <Button
            type="text"
            size="small"
            className="h-7 w-full justify-start px-1.5 text-sm text-[var(--ant-color-text-secondary)] hover:text-[var(--ant-color-text)]"
            disabled={isDefault}
            onClick={resetPinnedIds}
            icon={<UndoOutlined className="text-xs" />}
          >
            {'恢复默认'}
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
      togglePinned,
      visibleCustomizeRows,
    ],
  );

  return (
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
                shortcut.active ? 'bg-[var(--ant-color-fill-secondary)]' : ''
              }
              aria-label={typeof shortcut.label === 'string' ? shortcut.label : undefined}
              disabled={!blockedByMissingModel && shortcut.disabled}
              onClick={blockedByMissingModel ? showModelRequiredToast : shortcut.select}
              icon={shortcut.icon as React.ReactNode}
            />
          </Tooltip>
        );
      })}
      <Popover
        open={customizeOpen}
        onOpenChange={onCustomizeOpenChange}
        placement="topLeft"
        content={customizeContent}
        trigger="click"
      >
        <Tooltip title={customizeLabel} placement="top">
          <Button
            type="text"
            size="small"
            aria-label={customizeLabel}
            icon={<SettingOutlined />}
          />
        </Tooltip>
      </Popover>
    </div>
  );
};