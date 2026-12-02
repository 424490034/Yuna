// info 内置工具设置面板
// info 卡片列表展示 BUILTIN_SERVER_DEFS 全部内置工具 + 网页搜索源卡片
// info 点卡片内联展开配置；点「编辑」打开 Drawer 抽屉编辑（Form 提交 loading 态）
import { useCallback, useState } from 'react';
import { message } from 'antd';
import { useI18n } from '../../../i18n';
import {
  useBuiltinMcpSettings,
  useUpdateBuiltinMcpSettings,
  useWebSearchTestProvider,
} from '../../../apis/builtinTools';
import type {
  WebSearchTestProviderInput,
  WebSearchTestProviderResult,
} from '../../../apis/builtinTools';
import { BUILTIN_TOOL_CARDS, WEB_SEARCH_CARD_ID, pickSettingsValue } from '../../../hooks/builtinToolCards';
import type { BuiltinConfigField, DrawerEditTarget } from './builtinTools.types';
import { BuiltinToolEditDrawer } from './BuiltinToolEditDrawer';
import { BuiltinToolsCardList } from './BuiltinToolsCardList';
import { FindSettingsCard } from './FindSettingsCard';
import { AgentCapabilityToolsCard } from './AgentCapabilityToolsCard';
import { WebSearchProviderDrawer } from './WebSearchProviderDrawer';
import { useWebSearchPanelConfig } from './useWebSearchPanelConfig';
import { useBuiltinToolEnable } from './useBuiltinToolEnable';

/**
 * 内置工具设置面板
 */
export function BuiltinToolsPanel() {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 展开的卡片 id（单开语义）
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // info 抽屉编辑目标
  const [editTarget, setEditTarget] = useState<DrawerEditTarget | null>(null);
  // info 保存中（抽屉提交 loading 态）
  const [saving, setSaving] = useState(false);
  // info 抽屉挂载容器（设置浮层根，挂载后回填）
  const [containerEl, setContainerEl] = useState<HTMLElement | null>(null);

  // info 内置设置查询（挂载即拉取）
  const [settingsRes, refetchSettings] = useBuiltinMcpSettings();
  // info 内置设置更新
  const [, updateSettings] = useUpdateBuiltinMcpSettings();
  // info 网页搜索配置查询、保存与保存后刷新
  const {
    config: webSearch,
    loaded: webSearchLoaded,
    configured: webSearchConfigured,
    fields: webSearchFields,
    buildValues: buildWebSearchValues,
    save: saveWebSearch,
  } = useWebSearchPanelConfig();
  // info 网页搜索源连接测试
  const [, runTestProvider] = useWebSearchTestProvider();
  // info 按需内置工具真实运行态与启停（GitHub CLI / 视频理解 / 内容聚合）
  const {
    enabledMap,
    togglingMap,
    errorMap,
    toggle,
    clearError,
  } = useBuiltinToolEnable(t);

  // info 内置设置数据
  const settings = settingsRes.data?.data;

  // info 卡片头点击展开/收起（切换卡片时清除当前卡内联错误）
  const handleToggle = useCallback(
    (cardId: string) => {
      clearError(cardId);
      setExpandedId((prev) => (prev === cardId ? null : cardId));
    },
    [clearError],
  );

  // info 根容器回调 ref：抽屉上溯到设置浮层根，避免内容区祖先 transform 限制 fixed 层级
  const attachRoot = useCallback((node: HTMLDivElement | null) => {
    setContainerEl(node?.closest<HTMLElement>('.ref-settings-backdrop') ?? node);
  }, []);

  // info 组装内置工具卡片的当前值快照
  const buildBuiltinValues = useCallback(
    (fields: BuiltinConfigField[]): Record<string, unknown> => {
      const result: Record<string, unknown> = {};
      for (const field of fields) {
        result[field.key] = pickSettingsValue(settings ?? {}, field.key);
      }
      return result;
    },
    [settings],
  );

  // info 打开内置工具编辑抽屉
  const openBuiltinEdit = useCallback(
    (cardId: string) => {
      const card = BUILTIN_TOOL_CARDS.find((item) => item.builtinId === cardId);
      if (!card) return;
      setEditTarget({
        cardId,
        title: card.displayName,
        fields: card.configFields,
        values: buildBuiltinValues(card.configFields),
      });
    },
    [buildBuiltinValues],
  );

  // info 打开网页搜索编辑抽屉
  const openWebSearchEdit = useCallback(() => {
    setEditTarget({
      cardId: WEB_SEARCH_CARD_ID,
      title: t('settings.builtinTools.webSearchCard'),
      fields: webSearchFields,
      values: buildWebSearchValues(),
    });
  }, [buildWebSearchValues, t, webSearchFields]);

  // info 抽屉提交：按 cardId 分发到对应保存通道
  // info 失败时保留抽屉并提示，成功才关闭
  const handleEditSubmit = useCallback(
    (values: Record<string, unknown>) => {
      if (!editTarget) return;
      if (editTarget.cardId === WEB_SEARCH_CARD_ID) {
        // info 网页搜索：保存成功即回填卡片并关闭抽屉，后台重查同步服务端数据
        setSaving(true);
        saveWebSearch(values)
          .then(() => setEditTarget(null))
          .catch(() => {
            message.error(t('settings.builtinTools.saveFailed'));
          })
          .finally(() => setSaving(false));
        return;
      }
      // info 内置工具：按卡片 key 前缀拆 patch（如 braveSearch.apiKey → { braveSearch: { apiKey } }）
      const patch: Record<string, Record<string, unknown>> = {};
      for (const field of editTarget.fields) {
        const [section, key] = field.key.split('.');
        if (!section || !key) continue;
        let value = values[field.key];
        // info 列表字段：文本框多行 → 字符串数组
        if (field.kind === 'list') {
          value = String(value ?? '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
        }
        // info 数字字段：InputNumber 空值不写入
        if (field.kind === 'number' && (value === null || value === undefined || value === '')) {
          continue;
        }
        patch[section] = { ...(patch[section] ?? {}), [key]: value };
      }
      setSaving(true);
      updateSettings({ data: { patch } })
        .then(() => {
          refetchSettings();
          setEditTarget(null);
        })
        .catch(() => {
          message.error(t('settings.builtinTools.saveFailed'));
        })
        .finally(() => setSaving(false));
    },
    [editTarget, refetchSettings, saveWebSearch, t, updateSettings],
  );

  // info 连接测试回调（返回后端结果供卡片展示）
  const handleTestProvider = useCallback(
    async (input: WebSearchTestProviderInput): Promise<WebSearchTestProviderResult> => {
      const response = await runTestProvider({ data: input });
      return response.data.data;
    },
    [runTestProvider],
  );

  // info 关闭抽屉
  const closeDrawer = useCallback(() => setEditTarget(null), []);

  // info 数据加载中
  const loading = !settingsRes.data || !webSearchLoaded;

  return (
    <div className="ref-settings-panel" ref={attachRoot}>
      <p className="ref-settings-lead">{t('settings.builtinTools.lead')}</p>
      <FindSettingsCard />
      <AgentCapabilityToolsCard />
      {loading ? (
        <p className="ref-builtin-tool-empty">{t('settings.builtinTools.loading')}</p>
      ) : (
        <BuiltinToolsCardList
          t={t}
          expandedId={expandedId}
          onToggle={handleToggle}
          settings={settings ?? {}}
          webSearch={webSearch}
          webSearchFields={webSearchFields}
          webSearchConfigured={webSearchConfigured}
          buildWebSearchValues={buildWebSearchValues}
          onEditWebSearch={openWebSearchEdit}
          onEditBuiltin={openBuiltinEdit}
          enabledMap={enabledMap}
          togglingMap={togglingMap}
          errorMap={errorMap}
          onToggleBuiltin={toggle}
        />
      )}
      {/* info 网页搜索源富配置抽屉（挂载当前窗口浮层根） */}
      {editTarget?.cardId === WEB_SEARCH_CARD_ID ? (
        <WebSearchProviderDrawer
          open
          title={editTarget.title}
          config={webSearch}
          saving={saving}
          containerEl={containerEl}
          onSubmit={handleEditSubmit}
          onClose={closeDrawer}
          testProvider={handleTestProvider}
        />
      ) : (
        <BuiltinToolEditDrawer
          open={editTarget !== null}
          title={editTarget?.title ?? ''}
          fields={editTarget?.fields ?? []}
          values={editTarget?.values ?? {}}
          saving={saving}
          containerEl={containerEl}
          onSubmit={handleEditSubmit}
          onClose={closeDrawer}
        />
      )}
    </div>
  );
}
