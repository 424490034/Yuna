// info 内置工具设置卡片列表（网页搜索源卡片 + 内置工具卡片，点卡片展开配置）
import { Button } from 'antd';
import type { WebSearchStoreConfig } from '../../../apis/builtinTools';
import { BUILTIN_TOOL_CARDS, WEB_SEARCH_CARD_ID, pickSettingsValue } from '../../../hooks/builtinToolCards';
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
              // info provider 展示名（从网页搜索配置取）
              const providerId = field.key.split('.')[1];
              const providerName = webSearch?.providers.find((provider) => provider.id === providerId)?.name ?? providerId;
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
      {BUILTIN_TOOL_CARDS.map((card) => (
        <CardItem key={card.builtinId}>
          <CardHead type="button" aria-expanded={expandedId === card.builtinId} onClick={() => onToggle(card.builtinId)}>
            <CardHeadText>
              <CardTitleRow>
                {card.displayName}
                <StatusBadge $on={card.autoStart}>
                  {card.autoStart ? t('settings.builtinTools.statusEnabled') : t('settings.builtinTools.statusDisabled')}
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
      ))}
    </CardList>
  );
}
