// info 内置工具设置卡片列表（网页搜索源卡片 + 内置工具卡片，点卡片展开配置）
import { Button, Switch } from 'antd';
import type { WebSearchStoreConfig } from '../../../apis/builtinTools';
import { BUILTIN_TOOL_CARDS, WEB_SEARCH_CARD_ID, pickSettingsValue } from '../../../hooks/builtinToolCards';
import type { BuiltinConfigField } from './builtinTools.types';
import { formatDisplayValue } from './builtinToolsFormat';

// info 卡片列表入参（聚合面板状态与回调）
export interface BuiltinToolsCardListProps {
  // info i18n 翻译函数
  t: (key: string) => string;
  // info 当前展开的卡片 id
  expandedId: string | null;
  // info 卡片头点击展开/收起
  onToggle: (cardId: string) => void;
  // info 内置设置数据
  settings: Record<string, unknown>;
  // info 网页搜索配置数据
  webSearch: WebSearchStoreConfig | undefined;
  // info 网页搜索 provider 字段清单
  webSearchFields: BuiltinConfigField[];
  // info 网页搜索是否已配置
  webSearchConfigured: boolean;
  // info 组装网页搜索当前值快照
  buildWebSearchValues: () => Record<string, unknown>;
  // info 打开网页搜索编辑抽屉
  onEditWebSearch: () => void;
  // info 打开指定内置工具编辑抽屉
  onEditBuiltin: (builtinId: string) => void;
  // info 各按需 builtinId 真实运行态（connected 视为已启用）
  enabledMap: Record<string, boolean>;
  // info 各按需 builtinId 启停请求进行中标记
  togglingMap: Record<string, boolean>;
  // info 各按需 builtinId 最近一次启停失败的内联文案
  errorMap: Record<string, string | null>;
  // info 切换指定 builtinId 启用状态
  onToggleBuiltin: (builtinId: string, enabled: boolean) => void;
}

/**
 * 状态徽标视觉变体（已启用/已配置为 connected，否则为 not-started）
 * @param on 是否处于启用或已配置状态
 * @returns 徽标修饰类名
 */
function statusClass(on: boolean): string {
  return on ? 'ref-mcp-status--connected' : 'ref-mcp-status--not-started';
}

/**
 * 内置工具设置卡片列表
 */
export function BuiltinToolsCardList(props: BuiltinToolsCardListProps) {
  const { t, expandedId, onToggle, settings, webSearch, webSearchFields } = props;
  // info 网页搜索 provider 值快照（展开时读取）
  const webSearchValues = webSearchFields.length > 0 && expandedId === WEB_SEARCH_CARD_ID ? props.buildWebSearchValues() : {};
  // info 仅展示用户已填写 Key 的搜索源，未配置源不占列表
  const configuredWebSearchFields = webSearchFields.filter((field) => {
    const value = webSearchValues[field.key];
    return typeof value === 'string' && value.trim() !== '';
  });

  return (
    <ul className="ref-builtin-tools-list">
      {/* info 网页搜索源卡片（provider 配置含 deepseek 搜索 apiKey） */}
      <li className="ref-mcp-server-row">
        <button
          type="button"
          className="ref-mcp-server-head ref-builtin-tool-head"
          aria-expanded={expandedId === WEB_SEARCH_CARD_ID}
          onClick={() => onToggle(WEB_SEARCH_CARD_ID)}
        >
          <span className="ref-settings-field-label-group">
            <span className="ref-mcp-server-info">
              <span className="ref-mcp-server-name">{t('settings.builtinTools.webSearchCard')}</span>
              <span className={`ref-mcp-status ${statusClass(props.webSearchConfigured)}`}>
                {props.webSearchConfigured ? t('settings.builtinTools.statusConfigured') : t('settings.builtinTools.statusNotConfigured')}
              </span>
            </span>
            <span className="ref-builtin-tool-desc">{t('settings.builtinTools.webSearchCardDesc')}</span>
          </span>
        </button>
        {expandedId === WEB_SEARCH_CARD_ID && (
          <div className="ref-builtin-tool-body">
            {configuredWebSearchFields.length === 0 ? (
              <p className="ref-builtin-tool-empty">
                {t('settings.builtinTools.webSearchNoConfigured')}
              </p>
            ) : null}
            {configuredWebSearchFields.map((field) => {
              // info provider 展示名（抽屉字段覆盖优先，其次取库中已存名，最后回退 id）
              const providerId = field.key.split('.')[1];
              const providerName =
                field.labelOverride ??
                (webSearch?.providers ?? []).find((provider) => provider.id === providerId)?.name ??
                providerId;
              return (
                <div key={field.key} className="ref-builtin-tool-field">
                  <span className="ref-builtin-tool-field-label">{providerName}</span>
                  <span className="ref-builtin-tool-field-value">
                    {formatDisplayValue(
                      field,
                      webSearchValues[field.key],
                      t('settings.builtinTools.statusConfigured'),
                      t('settings.builtinTools.statusNotConfigured'),
                    )}
                  </span>
                </div>
              );
            })}
            <div className="ref-builtin-tool-actions">
              {/* info 编辑入口（aria-label 固定可访问名，避免卡片描述干扰检索） */}
              <Button
                size="small"
                className="ref-settings-inline-btn"
                aria-label="edit-builtin-card"
                onClick={props.onEditWebSearch}
              >
                {t('settings.builtinTools.edit')}
              </Button>
            </div>
          </div>
        )}
      </li>
      {/* info 内置工具卡片列表 */}
      {BUILTIN_TOOL_CARDS.map((card) => {
        // info 按需内置 server 使用真实运行态，其余沿用默认自动连接状态
        const isOnDemand = card.enableSwitch === true;
        const enabled = isOnDemand ? (props.enabledMap[card.builtinId] ?? false) : card.autoStart;
        // info 当前卡启停请求进行中标记
        const toggling = props.togglingMap[card.builtinId] ?? false;
        // info 当前卡内联错误文案（仅展开卡读取，避免全列表开销）
        const cardError = expandedId === card.builtinId ? (props.errorMap[card.builtinId] ?? null) : null;
        return (
          <li key={card.builtinId} className="ref-mcp-server-row">
            <button
              type="button"
              className="ref-mcp-server-head ref-builtin-tool-head"
              aria-expanded={expandedId === card.builtinId}
              onClick={() => onToggle(card.builtinId)}
            >
              <span className="ref-settings-field-label-group">
                <span className="ref-mcp-server-info">
                  <span className="ref-mcp-server-name">{card.displayName}</span>
                  <span className={`ref-mcp-status ${statusClass(enabled)}`}>
                    {enabled ? t('settings.builtinTools.statusEnabled') : t('settings.builtinTools.statusDisabled')}
                  </span>
                </span>
                <span className="ref-builtin-tool-desc">{card.description}</span>
              </span>
            </button>
            {expandedId === card.builtinId && (
              <div className="ref-builtin-tool-body">
                {/* info 无配置项卡片展示提示 */}
                {card.configFields.length === 0 ? (
                  <p className="ref-builtin-tool-empty">{t('settings.builtinTools.noConfig')}</p>
                ) : (
                  card.configFields.map((field) => (
                    <div key={field.key} className="ref-builtin-tool-field">
                      <span className="ref-builtin-tool-field-label">{t(field.labelKey)}</span>
                      <span className="ref-builtin-tool-field-value">
                        {formatDisplayValue(
                          field,
                          pickSettingsValue(settings, field.key),
                          t('settings.builtinTools.statusEnabled'),
                          t('settings.builtinTools.statusDisabled'),
                        )}
                      </span>
                    </div>
                  ))
                )}
                {/* info 按需内置 server 启用开关（真实调用启停接口） */}
                {card.enableSwitch && (
                  <>
                    {/* info 启停失败的内联引导（后端文案） */}
                    {cardError && (
                      <p role="alert" className="ref-builtin-tool-inline-error">{cardError}</p>
                    )}
                    <div className="ref-settings-git-field">
                      <span className="ref-settings-git-label">{t('settings.builtinTools.enableOnDemand')}</span>
                      <Switch
                        size="small"
                        checked={enabled}
                        loading={toggling}
                        disabled={toggling}
                        aria-label={`toggle-builtin-enabled-${card.builtinId}`}
                        onChange={(checked) => props.onToggleBuiltin(card.builtinId, checked)}
                      />
                    </div>
                  </>
                )}
                {/* info 有配置项才显示编辑入口 */}
                {card.configFields.length > 0 && (
                  <div className="ref-builtin-tool-actions">
                    {/* info 编辑入口（aria-label 固定可访问名，避免卡片描述干扰检索） */}
                    <Button
                      size="small"
                      className="ref-settings-inline-btn"
                      aria-label="edit-builtin-card"
                      onClick={() => props.onEditBuiltin(card.builtinId)}
                    >
                      {t('settings.builtinTools.edit')}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
