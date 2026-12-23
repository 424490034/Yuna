// info 编码 CLI 设置面板内容区（搜索 + 全局功能区 + 折叠列表）
// info 数据经 store 切片订阅：全局刷新不会带动工具面板整片重渲染
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { SettingOutlined, StarFilled } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import type { CliToolOption } from '../../../hooks/codeCli/types';
import { useCodeCliActions, useCodeCliProviderSummaries, useCodeCliSidebarTools } from '../../../hooks/codeCli/store/codeCliStoreHooks';
import { CodeCliDiagnoseDialog } from './CodeCliDiagnoseDialog';
import { CustomToolManager } from './CustomToolManager';
import { InstallSettingsDialog } from './dialogs/InstallSettingsDialog';
import { ToolAccordionItem } from './ToolAccordionItem';
import {
  readPinnedTools,
  togglePinnedTool,
  toolBodyDomId,
  writePinnedTools,
} from './pinnedTools';
import {
  CustomToolArea,
  InstallSettingsBar,
  InstallSettingsDesc,
  InstallSettingsText,
  InstallSettingsTitle,
  PinnedArea,
  PinnedAreaLabel,
  PinnedChip,
} from './settingsCodeCliPanel.styles';

// info 顶部搜索图标
function IconSearch({ className }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" strokeLinecap="round" />
    </svg>
  );
}

// info 内容区入参
interface SettingsCodeCliPanelContentProps {
  // info 深链工具 id（初始化展开与滚动）
  deepLinkToolId: string | null;
  // info 请求全局强刷（展开工具时触发）
  onRequestRefresh: () => void;
}

/** 编码 CLI 设置面板内容区 */
export const SettingsCodeCliPanelContent = memo(function SettingsCodeCliPanelContent(
  props: SettingsCodeCliPanelContentProps,
) {
  const { deepLinkToolId, onRequestRefresh } = props;
  // info i18n
  const { t } = useI18n();
  // info 全局稳定操作集
  const actions = useCodeCliActions();
  // info 侧栏工具与供应商摘要（低频切片）
  const sidebarTools = useCodeCliSidebarTools();
  const providerSummaries = useCodeCliProviderSummaries();
  // info 搜索词
  const [search, setSearch] = useState('');
  // info 展开态
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>(() =>
    deepLinkToolId ? { [deepLinkToolId]: true } : {},
  );
  // info 已挂载展开体（收起不卸载）
  const [mountedMap, setMountedMap] = useState<Record<string, boolean>>(() =>
    deepLinkToolId ? { [deepLinkToolId]: true } : {},
  );
  // info 固定工具
  const [pinnedTools, setPinnedTools] = useState<string[]>(() => readPinnedTools());
  // info 弹窗可见态
  const [installSettingsOpen, setInstallSettingsOpen] = useState(false);
  const [diagnoseOpen, setDiagnoseOpen] = useState(false);
  // info 弹窗挂载容器
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);
  // info 弹窗挂载点（上溯设置浮层根，保证全屏覆盖）
  const attachRoot = useCallback((node: HTMLDivElement | null) => {
    setContainerEl(node?.closest<HTMLElement>('.ref-settings-backdrop') ?? node);
  }, []);
  // info 延迟搜索词
  const deferredSearch = useDeferredValue(search);
  // info 过滤后的工具清单
  const visibleTools = useMemo(() => {
    const keyword = deferredSearch.trim().toLowerCase();
    if (!keyword) return sidebarTools;
    return sidebarTools.filter(
      (tool) =>
        tool.label.toLowerCase().includes(keyword) ||
        (providerSummaries[tool.value] ?? '').toLowerCase().includes(keyword),
    );
  }, [sidebarTools, providerSummaries, deferredSearch]);
  // info 展开/收起（展开时懒挂载并请求全局强刷）
  const handleToggle = useCallback(
    (toolId: string, open: boolean) => {
      setExpandedMap((prev) => ({ ...prev, [toolId]: open }));
      if (!open) return;
      setMountedMap((prev) => (prev[toolId] ? prev : { ...prev, [toolId]: true }));
      onRequestRefresh();
    },
    [onRequestRefresh],
  );
  // info 切换固定
  const handleTogglePin = useCallback((toolId: string) => {
    setPinnedTools((prev) => {
      const next = togglePinnedTool(prev, toolId);
      writePinnedTools(next);
      return next;
    });
  }, []);
  // info 快捷区跳转
  const focusTool = useCallback(
    (toolId: string) => {
      handleToggle(toolId, true);
      window.setTimeout(() => {
        document
          .getElementById(toolBodyDomId(toolId))
          ?.closest('li')
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 60);
    },
    [handleToggle],
  );
  // info 弹窗开合
  const openInstallSettings = useCallback(() => setInstallSettingsOpen(true), []);
  const closeInstallSettings = useCallback(() => setInstallSettingsOpen(false), []);
  const openDiagnose = useCallback(() => setDiagnoseOpen(true), []);
  const closeDiagnose = useCallback(() => setDiagnoseOpen(false), []);
  // info 固定工具选项
  const pinnedToolOptions = useMemo(
    () =>
      pinnedTools
        .map((toolId) => sidebarTools.find((tool) => tool.value === toolId))
        .filter((tool): tool is CliToolOption => tool !== undefined),
    [pinnedTools, sidebarTools],
  );
  // info 深链滚动（仅一次）
  useEffect(() => {
    if (!deepLinkToolId) return undefined;
    const timer = window.setTimeout(() => {
      document
        .getElementById(toolBodyDomId(deepLinkToolId))
        ?.closest('li')
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [deepLinkToolId]);

  return (
    <div className="ref-settings-panel" ref={attachRoot}>
      <p className="ref-settings-lead">{t('settings.codeCli.lead')}</p>
      <div className="ref-settings-models-toolbar">
        <div className="ref-settings-models-search-wrap ref-settings-models-search-wrap--compact">
          <IconSearch className="ref-settings-models-search-ico" />
          <input
            className="ref-settings-models-search"
            placeholder={t('settings.codeCli.searchPlaceholder')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      <InstallSettingsBar>
        <InstallSettingsText>
          <InstallSettingsTitle>{t('settings.codeCli.dialog.installSettings.title')}</InstallSettingsTitle>
          <InstallSettingsDesc>{t('settings.codeCli.installSettings.entryDesc')}</InstallSettingsDesc>
        </InstallSettingsText>
        <button type="button" className="ref-settings-add-model ref-settings-model-action-btn" onClick={openInstallSettings}>
          <SettingOutlined />
          <span>{t('settings.codeCli.installSettings.entryButton')}</span>
        </button>
      </InstallSettingsBar>
      <InstallSettingsBar>
        <InstallSettingsText>
          <InstallSettingsTitle>{t('settings.codeCli.diagnose.entryButton')}</InstallSettingsTitle>
          <InstallSettingsDesc>{t('settings.codeCli.diagnose.entryDesc')}</InstallSettingsDesc>
        </InstallSettingsText>
        <button type="button" className="ref-settings-add-model ref-settings-model-action-btn" onClick={openDiagnose}>
          <span>{t('settings.codeCli.diagnose.entryButton')}</span>
        </button>
      </InstallSettingsBar>
      <CustomToolArea>
        <CustomToolManager onCustomToolsChanged={actions.onCustomToolsChanged} containerEl={containerEl} />
      </CustomToolArea>
      {pinnedToolOptions.length > 0 && (
        <PinnedArea>
          <PinnedAreaLabel>
            <StarFilled /> {t('settings.codeCli.pin.title')}
          </PinnedAreaLabel>
          {pinnedToolOptions.map((tool) => (
            <PinnedChip key={tool.value} type="button" onClick={() => focusTool(tool.value)}>
              <tool.icon />
              <span>{tool.label}</span>
            </PinnedChip>
          ))}
        </PinnedArea>
      )}
      <ul className="ref-settings-provider-root-list">
        {visibleTools.map((tool) => (
          <ToolAccordionItem
            key={tool.value}
            tool={tool}
            containerEl={containerEl}
            expanded={expandedMap[tool.value] === true}
            mounted={mountedMap[tool.value] === true}
            onToggle={handleToggle}
            pinned={pinnedTools.includes(tool.value)}
            onTogglePin={handleTogglePin}
          />
        ))}
      </ul>
      <InstallSettingsDialog open={installSettingsOpen} onClose={closeInstallSettings} containerEl={containerEl} />
      <CodeCliDiagnoseDialog open={diagnoseOpen} onClose={closeDiagnose} containerEl={containerEl} />
    </div>
  );
});
