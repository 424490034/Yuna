// info 编码 CLI 设置面板外壳（介绍 + 搜索 + 全局功能区 + 折叠面板列表）
// info 全局功能区：下载源设置入口 + 自定义工具管理；折叠列表复用 ref-settings-provider-* 类名范式
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { SettingOutlined } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import { useCodeCliCore } from '../../../hooks/codeCli/useCodeCliCore';
import { CustomToolManager } from './CustomToolManager';
import { InstallSettingsDialog } from './dialogs/InstallSettingsDialog';
import { ToolAccordionItem } from './ToolAccordionItem';
import {
  CustomToolArea,
  InstallSettingsBar,
  InstallSettingsDesc,
  InstallSettingsText,
  InstallSettingsTitle,
} from './settingsCodeCliPanel.styles';

// info 顶部搜索图标（与设置页搜索框内联图标同形）
function IconSearch({ className }: { className?: string }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" strokeLinecap="round" />
    </svg>
  );
}

/** 编码 CLI 设置面板外壳组件 */
export function SettingsCodeCliPanel() {
  // info i18n 翻译函数（外壳可见文案）
  const { t } = useI18n();
  // info 顶部搜索（过滤工具面板）
  const [search, setSearch] = useState('');
  // info 各工具展开态（toolId → 是否展开）
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  // info 已挂载工具集合（首次展开后保持，收起不卸载）
  const [mountedMap, setMountedMap] = useState<Record<string, boolean>>({});
  // info 展开计数信号（任一面板展开时递增，驱动数据强刷）
  const [expandSignal, setExpandSignal] = useState(0);
  // info 下载源设置对话框可见
  const [installSettingsOpen, setInstallSettingsOpen] = useState(false);
  // info 面板根容器（弹窗挂载点；state 化确保挂载后回填触发重渲染）
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);
  // info 根容器回调 ref（首渲染 ref.current 为 null，state 化后弹窗容器随挂载更新）
  // info 弹窗挂载点上溯到设置浮层根（ref-settings-backdrop）：中间祖先含 transform 会把 fixed
  //      弹窗限制在内容区内，挂到浮层根才能全屏覆盖（含左侧导航）
  const attachRoot = useCallback((node: HTMLDivElement | null) => {
    setContainerEl(node?.closest<HTMLElement>('.ref-settings-backdrop') ?? node);
  }, []);
  // info 面板业务核心层（配置/供应商/版本/摘要全局单例）
  const core = useCodeCliCore({ expandSignal });
  // info 延迟搜索词（重过滤不阻塞输入）
  const deferredSearch = useDeferredValue(search);
  // info 过滤后的工具清单（label 或供应商摘要命中）
  const visibleTools = useMemo(() => {
    const keyword = deferredSearch.trim().toLowerCase();
    if (!keyword) return core.sidebarTools;
    return core.sidebarTools.filter(
      (tool) =>
        tool.label.toLowerCase().includes(keyword) ||
        (core.providerSummaries[tool.value] ?? '').toLowerCase().includes(keyword),
    );
  }, [core.sidebarTools, core.providerSummaries, deferredSearch]);
  // info 展开/收起处理（展开时记录懒挂载标记并递增强刷信号）
  const handleToggle = useCallback((toolId: string, open: boolean) => {
    setExpandedMap((prev) => ({ ...prev, [toolId]: open }));
    if (open) {
      setMountedMap((prev) => (prev[toolId] ? prev : { ...prev, [toolId]: true }));
      setExpandSignal((signal) => signal + 1);
    }
  }, []);
  // info 打开下载源设置对话框
  const openInstallSettings = useCallback(() => setInstallSettingsOpen(true), []);
  // info 关闭下载源设置对话框
  const closeInstallSettings = useCallback(() => setInstallSettingsOpen(false), []);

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
        <button
          type="button"
          className="ref-settings-add-model ref-settings-model-action-btn"
          onClick={openInstallSettings}
        >
          <SettingOutlined />
          <span>{t('settings.codeCli.installSettings.entryButton')}</span>
        </button>
      </InstallSettingsBar>
      <CustomToolArea>
        {/* info 自定义工具管理（增删改完成后核心层刷新自定义工具行） */}
        <CustomToolManager onCustomToolsChanged={core.onCustomToolsChanged} containerEl={containerEl} />
      </CustomToolArea>
      <ul className="ref-settings-provider-root-list">
        {visibleTools.map((tool) => (
          <ToolAccordionItem
            key={tool.value}
            core={core}
            tool={tool}
            containerEl={containerEl}
            expanded={expandedMap[tool.value] === true}
            mounted={mountedMap[tool.value] === true}
            onToggle={handleToggle}
          />
        ))}
      </ul>
      {/* info 下载源设置对话框（挂载到面板根容器内） */}
      <InstallSettingsDialog
        open={installSettingsOpen}
        onClose={closeInstallSettings}
        containerEl={containerEl}
      />
    </div>
  );
}
