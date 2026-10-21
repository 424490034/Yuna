// info 编码 CLI 设置面板外壳（介绍 + 搜索 + 全局功能区 + 折叠面板列表）
// info 全局功能区：下载源设置入口 + 自定义工具管理；折叠列表复用 ref-settings-provider-* 类名范式
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { SettingOutlined, StarFilled } from '@ant-design/icons';
import { useI18n } from '../../../i18n';
import { useCodeCliCore } from '../../../hooks/codeCli/useCodeCliCore';
import type { CliToolOption } from '../../../hooks/codeCli/types';
import { CodeCliDiagnoseDialog } from './CodeCliDiagnoseDialog';
import { CustomToolManager } from './CustomToolManager';
import { InstallSettingsDialog } from './dialogs/InstallSettingsDialog';
import { ToolAccordionItem } from './ToolAccordionItem';
import {
  readPinnedTools,
  readToolIdFromUrl,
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
  // info 深链指定的工具 id（`?tool=<id>`，仅初始化读取一次）
  const deepLinkToolId = useMemo(() => readToolIdFromUrl(), []);
  // info 各工具展开态（toolId → 是否展开；深链指定的工具初始化即展开）
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>(() =>
    deepLinkToolId ? { [deepLinkToolId]: true } : {},
  );
  // info 已挂载工具集合（首次展开后保持，收起不卸载；深链工具初始化即挂载）
  const [mountedMap, setMountedMap] = useState<Record<string, boolean>>(() =>
    deepLinkToolId ? { [deepLinkToolId]: true } : {},
  );
  // info 展开计数信号（任一面板展开时递增，驱动数据强刷；深链展开计一次）
  const [expandSignal, setExpandSignal] = useState(() => (deepLinkToolId ? 1 : 0));
  // info 已固定的工具 id 列表（localStorage 持久化，跨入口一致）
  const [pinnedTools, setPinnedTools] = useState<string[]>(() => readPinnedTools());
  // info 下载源设置对话框可见
  const [installSettingsOpen, setInstallSettingsOpen] = useState(false);
  // info 诊断对话框可见（托管工具健康 + Claude 登录态）
  const [diagnoseOpen, setDiagnoseOpen] = useState(false);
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

  // info 切换固定状态（写入 localStorage）
  const handleTogglePin = useCallback((toolId: string) => {
    setPinnedTools((prev) => {
      const next = togglePinnedTool(prev, toolId);
      writePinnedTools(next);
      return next;
    });
  }, []);

  // info 快捷区跳转：展开目标工具并滚动到该折叠项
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
  // info 打开下载源设置对话框
  const openInstallSettings = useCallback(() => setInstallSettingsOpen(true), []);  // info 关闭下载源设置对话框
  const closeInstallSettings = useCallback(() => setInstallSettingsOpen(false), []);
  // info 打开诊断对话框
  const openDiagnose = useCallback(() => setDiagnoseOpen(true), []);
  // info 关闭诊断对话框
  const closeDiagnose = useCallback(() => setDiagnoseOpen(false), []);
  // info 快捷区展示的固定工具（过滤已不存在的固定项，保持固定顺序）
  const pinnedToolOptions = useMemo(
    () =>
      pinnedTools
        .map((toolId) => core.sidebarTools.find((tool) => tool.value === toolId))
        .filter((tool): tool is CliToolOption => tool !== undefined),
    [pinnedTools, core.sidebarTools],
  );

  // info 深链贴合：面板挂载后把目标折叠项滚入可视区（仅执行一次）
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
        <button
          type="button"
          className="ref-settings-add-model ref-settings-model-action-btn"
          onClick={openInstallSettings}
        >
          <SettingOutlined />
          <span>{t('settings.codeCli.installSettings.entryButton')}</span>
        </button>
      </InstallSettingsBar>
      <InstallSettingsBar>
        <InstallSettingsText>
          <InstallSettingsTitle>{t('settings.codeCli.diagnose.entryButton')}</InstallSettingsTitle>
          <InstallSettingsDesc>{t('settings.codeCli.diagnose.entryDesc')}</InstallSettingsDesc>
        </InstallSettingsText>
        <button
          type="button"
          className="ref-settings-add-model ref-settings-model-action-btn"
          onClick={openDiagnose}
        >
          <span>{t('settings.codeCli.diagnose.entryButton')}</span>
        </button>
      </InstallSettingsBar>
      <CustomToolArea>
        {/* info 自定义工具管理（增删改完成后核心层刷新自定义工具行） */}
        <CustomToolManager onCustomToolsChanged={core.onCustomToolsChanged} containerEl={containerEl} />
      </CustomToolArea>
      {/* info 已固定工具快捷区（点击展开并滚动到对应折叠项） */}
      {pinnedToolOptions.length > 0 && (
        <PinnedArea>
          <PinnedAreaLabel>
            <StarFilled /> {t('settings.codeCli.pin.title')}
          </PinnedAreaLabel>
          {pinnedToolOptions.map((tool) => (
            <PinnedChip
              key={tool.value}
              type="button"
              onClick={() => focusTool(tool.value)}
            >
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
            core={core}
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
      {/* info 下载源设置对话框（挂载到面板根容器内） */}
      <InstallSettingsDialog
        open={installSettingsOpen}
        onClose={closeInstallSettings}
        containerEl={containerEl}
      />
      {/* info 诊断对话框（托管工具健康 + Claude 登录态） */}
      <CodeCliDiagnoseDialog
        open={diagnoseOpen}
        onClose={closeDiagnose}
        containerEl={containerEl}
      />
    </div>
  );
}
