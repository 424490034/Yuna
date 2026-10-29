// info 内置工具设置面板
// info 卡片列表展示 BUILTIN_SERVER_DEFS 全部内置工具 + 网页搜索源卡片
// info 点卡片内联展开配置；点「编辑」打开 Drawer 抽屉编辑（Form 提交 loading 态）
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import {
  useBuiltinMcpSettings,
  useUpdateBuiltinMcpSettings,
  useWebSearchConfigQuery,
  useWebSearchConfigSave,
  type WebSearchStoreConfig,
} from '../../../apis/builtinTools';
import { BUILTIN_TOOL_CARDS, WEB_SEARCH_CARD_ID, pickSettingsValue } from '../../../hooks/builtinToolCards';
import type { BuiltinConfigField, DrawerEditTarget } from './builtinTools.types';
import { BuiltinToolEditDrawer } from './BuiltinToolEditDrawer';
import { BuiltinToolsCardList } from './BuiltinToolsCardList';
import { EmptyHint, PanelLead, PanelRoot } from './builtinTools.styles';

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
  // info 网页搜索配置查询（挂载即拉取）
  const [webSearchRes, refetchWebSearch] = useWebSearchConfigQuery();
  // info 网页搜索配置保存
  const [, saveWebSearch] = useWebSearchConfigSave();

  // info 内置设置数据
  const settings = settingsRes.data?.data;
  // info 网页搜索配置数据
  const webSearch = webSearchRes.data?.data;

  // info 网页搜索卡片启用徽标（任一 search 类型 provider 配置了 apiKey）
  const webSearchConfigured = useMemo(
    () => (webSearch?.providers ?? []).some((provider) => provider.type === 'search' && Boolean(provider.apiKey)),
    [webSearch],
  );

  // info 卡片头点击展开/收起
  const handleToggle = useCallback((cardId: string) => {
    setExpandedId((prev) => (prev === cardId ? null : cardId));
  }, []);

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

  // info 组装网页搜索卡片的当前值快照
  const buildWebSearchValues = useCallback((): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const provider of webSearch?.providers ?? []) {
      result[`provider.${provider.id}.apiKey`] = provider.apiKey;
      result[`provider.${provider.id}.enabled`] = provider.enabled;
    }
    return result;
  }, [webSearch]);

  // info 网页搜索卡片字段（由 provider 清单动态生成）
  const webSearchFields = useMemo<BuiltinConfigField[]>(() => {
    return (webSearch?.providers ?? [])
      .filter((provider) => provider.type === 'search')
      .map((provider) => ({
        key: `provider.${provider.id}.apiKey`,
        labelKey: 'settings.builtinTools.field.providerKey',
        labelOverride: provider.name,
        kind: 'text' as const,
        secret: true,
      }));
  }, [webSearch]);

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
  const handleEditSubmit = useCallback(
    (values: Record<string, unknown>) => {
      if (!editTarget) return;
      if (editTarget.cardId === WEB_SEARCH_CARD_ID) {
        // info 网页搜索：合并 apiKey/enabled 到整份配置后保存
        const base = webSearch;
        if (!base) return;
        const providers = base.providers.map((provider) => {
          const apiKey = values[`provider.${provider.id}.apiKey`];
          const enabled = values[`provider.${provider.id}.enabled`];
          return {
            ...provider,
            ...(apiKey !== undefined ? { apiKey: String(apiKey) } : {}),
            ...(enabled !== undefined ? { enabled: enabled === true } : {}),
          };
        });
        const next: WebSearchStoreConfig = { ...base, providers };
        setSaving(true);
        saveWebSearch({ data: next })
          .then(() => refetchWebSearch())
          .finally(() => {
            setSaving(false);
            setEditTarget(null);
          });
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
        .then(() => refetchSettings())
        .finally(() => {
          setSaving(false);
          setEditTarget(null);
        });
    },
    [editTarget, refetchSettings, refetchWebSearch, saveWebSearch, updateSettings, webSearch],
  );

  // info 关闭抽屉
  const closeDrawer = useCallback(() => setEditTarget(null), []);

  // info 数据加载中
  const loading = !settingsRes.data || !webSearchRes.data;

  return (
    <div className="ref-settings-panel" ref={attachRoot}>
      <PanelRoot>
        <PanelLead>{t('settings.builtinTools.lead')}</PanelLead>
        {loading ? (
          <EmptyHint>{t('settings.builtinTools.loading')}</EmptyHint>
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
          />
        )}
      </PanelRoot>
      {/* info 配置编辑抽屉（挂载当前窗口浮层根） */}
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
    </div>
  );
}
