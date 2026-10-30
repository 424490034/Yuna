// info 内置工具设置卡片列表（网页搜索源卡片 + 内置工具卡片，点卡片展开配置）
import { Button, Switch } from 'antd';
import type { WebSearchStoreConfig } from '../../../apis/builtinTools';
import { BUILTIN_TOOL_CARDS, GITHUB_BUILTIN_ID, WEB_SEARCH_CARD_ID, pickSettingsValue } from '../../../hooks/builtinToolCards';
import type { BuiltinConfigField } from './builtinTools.types';
import { formatDisplayValue } from './builtinToolsFormat';
import {
  BodyActions,
  BodyField,
  CardBody,
  CardDesc,
  CardHead,
  CardHeadText,
  CardItem,
  CardList,
  CardTitleRow,
  EmptyHint,
  FieldLabel,
  FieldValue,
  StatusBadge,
  InlineError,
} from './builtinTools.styles';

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
  // info GitHub CLI 真实运行态（已连接）
  githubEnabled: boolean;
  // info GitHub CLI 启停请求进行中
  githubToggling: boolean;
  // info GitHub CLI 最近一次启停失败的后端引导文案
  githubError: string | null;
  // info 切换 GitHub CLI 启用状态
  onToggleGithub: (enabled: boolean) => void;
}

/**
 * 内置工具设置卡片列表
 */
export function BuiltinToolsCardList(props: BuiltinToolsCardListProps) {
  const { t, expandedId, onToggle, settings, webSearch, webSearchFields } = props;
  // info 网页搜索 provider 值快照（展开时读取）
  const webSearchValues = webSearchFields.length > 0 && expandedId === WEB_SEARCH_CARD_ID ? props.buildWebSearchValues() : {};

  return (
    <CardList>
      {/* info 网页搜索源卡片（provider 配置含 deepseek 搜索 apiKey） */}
      <CardItem>
        <CardHead type="button" aria-expanded={expandedId === WEB_SEARCH_CARD_ID} onClick={() => onToggle(WEB_SEARCH_CARD_ID)}>
          <CardHeadText>
            <CardTitleRow>
              {t('settings.builtinTools.webSearchCard')}
              <StatusBadge $on={props.webSearchConfigured}>
                {props.webSearchConfigured ? t('settings.builtinTools.statusConfigured') : t('settings.builtinTools.statusNotConfigured')}
              </StatusBadge>
            </CardTitleRow>
            <CardDesc>{t('settings.builtinTools.webSearchCardDesc')}</CardDesc>
          </CardHeadText>
        </CardHead>
        {expandedId === WEB_SEARCH_CARD_ID && (
          <CardBody>
            {webSearchFields.map((field) => {
              // info provider 展示名（抽屉字段覆盖优先，其次取库中已存名，最后回退 id）
              const providerId = field.key.split('.')[1];
              const providerName =
                field.labelOverride ??
                (webSearch?.providers ?? []).find((provider) => provider.id === providerId)?.name ??
                providerId;
              return (
                <BodyField key={field.key}>
                  <FieldLabel>{providerName}</FieldLabel>
                  <FieldValue>
                    {formatDisplayValue(
                      field,
                      webSearchValues[field.key],
                      t('settings.builtinTools.statusConfigured'),
                      t('settings.builtinTools.statusNotConfigured'),
                    )}
                  </FieldValue>
                </BodyField>
              );
            })}
            <BodyActions>
              {/* info 编辑入口（aria-label 固定可访问名，避免卡片描述干扰检索） */}
              <Button size="small" aria-label="edit-builtin-card" onClick={props.onEditWebSearch}>
                {t('settings.builtinTools.edit')}
              </Button>
            </BodyActions>
          </CardBody>
        )}
      </CardItem>
      {/* info 内置工具卡片列表 */}
      {BUILTIN_TOOL_CARDS.map((card) => {
        // info 按需内置 server 使用真实运行态，其余沿用默认自动连接状态
        const isOnDemand = card.builtinId === GITHUB_BUILTIN_ID;
        const enabled = isOnDemand ? props.githubEnabled : card.autoStart;
        return (
          <CardItem key={card.builtinId}>
            <CardHead type="button" aria-expanded={expandedId === card.builtinId} onClick={() => onToggle(card.builtinId)}>
              <CardHeadText>
                <CardTitleRow>
                  {card.displayName}
                  <StatusBadge $on={enabled}>
                    {enabled ? t('settings.builtinTools.statusEnabled') : t('settings.builtinTools.statusDisabled')}
                  </StatusBadge>
                </CardTitleRow>
                <CardDesc>{card.description}</CardDesc>
              </CardHeadText>
            </CardHead>
            {expandedId === card.builtinId && (
              <CardBody>
                {/* info 无配置项卡片展示提示 */}
                {card.configFields.length === 0 ? (
                  <EmptyHint>{t('settings.builtinTools.noConfig')}</EmptyHint>
                ) : (
                  card.configFields.map((field) => (
                    <BodyField key={field.key}>
                      <FieldLabel>{t(field.labelKey)}</FieldLabel>
                      <FieldValue>
                        {formatDisplayValue(
                          field,
                          pickSettingsValue(settings, field.key),
                          t('settings.builtinTools.statusEnabled'),
                          t('settings.builtinTools.statusDisabled'),
                        )}
                      </FieldValue>
                    </BodyField>
                  ))
                )}
                {/* info 按需内置 server 启用开关（真实调用启停接口） */}
                {card.enableSwitch && (
                  <>
                    {/* info 启停失败的内联引导（后端文案） */}
                    {props.githubError && (
                      <InlineError role="alert">{props.githubError}</InlineError>
                    )}
                    <BodyActions>
                      <FieldLabel>{t('settings.builtinTools.enableOnDemand')}</FieldLabel>
                      <Switch
                        size="small"
                        checked={props.githubEnabled}
                        loading={props.githubToggling}
                        disabled={props.githubToggling}
                        aria-label="toggle-github-enabled"
                        onChange={props.onToggleGithub}
                      />
                    </BodyActions>
                  </>
                )}
                {/* info 有配置项才显示编辑入口 */}
                {card.configFields.length > 0 && (
                  <BodyActions>
                    {/* info 编辑入口（aria-label 固定可访问名，避免卡片描述干扰检索） */}
                    <Button size="small" aria-label="edit-builtin-card" onClick={() => props.onEditBuiltin(card.builtinId)}>
                      {t('settings.builtinTools.edit')}
                    </Button>
                  </BodyActions>
                )}
              </CardBody>
            )}
          </CardItem>
        );
      })}
    </CardList>
  );
}
