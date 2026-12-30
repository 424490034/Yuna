/**
 * DshOfficialItemsSection — 官方/内置插件条目区（官方 plugins.item 槽位宿主容器）。
 *
 * 负责：
 *   - 列出 plugins.item 贡献（卡片标题 + summary 视图 + plugins.item.control keyed 控件）
 *   - 点击进入详情：plugins.item 的 page 视图 + 头部控制项（keyed ui-cua 等）
 *   - 响应 PLUGIN_SETTINGS_OPEN_EVENT（pluginNavigation.openItem）直达对应条目详情
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import styled from 'styled-components';
import { message } from 'antd';

import { useI18n } from '../../../i18n';
import { PLUGIN_SETTINGS_OPEN_EVENT, pluginSlotRegistry, resolvePluginSlotTitle } from '../../../extensions/pluginSlotsCore';
import { PluginSlotOutlet } from '../../../extensions/PluginSlotOutlet';
import type { PluginSlotContext } from '../../../extensions/pluginSlotsCore';
import {
  consumeDshOfficialItem,
  getPendingDshOfficialItem,
  subscribeDshOfficialItem,
} from '../../../extensions/dshOfficialItemNavigation';

/** 官方条目卡片列表容器 */
const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
`;

/** 区块标题 */
const SectionTitle = styled.h2`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: var(--void-fg-0);
`;

/** 区块说明 */
const SectionDesc = styled.p`
  margin: 0;
  font-size: var(--void-font-size-sm);
  color: var(--void-fg-2);
`;

/** 条目卡片列表 */
const ItemList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 单条目卡片 */
const ItemCard = styled.div`
  border: 1px solid var(--void-border-soft);
  background: var(--void-bg-1);
  border-radius: var(--void-radius-lg);
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

/** 宽预览卡片：仅用于预览图需要独占整行的内置插件条目 */
const WidePreviewCard = styled(ItemCard)`
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  & .ref-plugin-detail-preview {
    margin-top: 0;
  }
`;

/** 宽预览卡片头部：标题说明在左，配置与开关在右且顶部与标题齐平 */
const ItemHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
`;

/** 条目信息区 */
const ItemInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
`;

/** 条目标题 */
const ItemTitle = styled.strong`
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: var(--void-fg-0);
`;

/** 条目摘要 */
const ItemSummary = styled.div`
  font-size: var(--void-font-size-sm);
  color: var(--void-fg-2);
  line-height: 1.5;
`;

/** 条目右侧控件区 */
const ItemActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
`;

/** 详情页头部 */
const DetailHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
`;

/** 详情页返回按钮 */
const BackButton = styled.button`
  appearance: none;
  border: 1px solid var(--void-border);
  background: var(--void-bg-1);
  color: var(--void-fg-1);
  border-radius: var(--void-radius-sm);
  padding: 4px 10px;
  font-size: var(--void-font-size-sm);
  cursor: pointer;
  &:hover {
    background: var(--void-bg-3);
  }
`;

/** 详情页标题 */
const DetailTitle = styled.h2`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: var(--void-fg-0);
  flex: 1;
`;

/** 详情页正文容器 */
const DetailBody = styled.div`
  border: 1px solid var(--void-border-soft);
  background: var(--void-bg-1);
  border-radius: var(--void-radius-lg);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

/** 条目元信息（宿主渲染期取） */
interface OfficialItemEntry {
  /** 条目 id（entryId/cellKey；keyed 控件键） */
  id: string;
  /** 注册所属插件 id */
  pluginId: string;
  /** 本地化标题 */
  title: string;
}

/**
 * 官方插件条目区（无 contributions 时不渲染）
 *
 * @returns 官方条目列表或详情视图
 */
export function DshOfficialItemsSection(): ReactElement | null {
  const { t } = useI18n();
  // info 订阅槽位注册表版本：插件异步激活后条目与控件自动刷新
  const version = useSyncExternalStore(
    pluginSlotRegistry.subscribe,
    pluginSlotRegistry.getVersion,
    pluginSlotRegistry.getVersion,
  );
  // info 当前打开详情的条目 id（null 表示列表态）
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  // info 详情容器引用：重复定位到当前条目时滚动回详情顶部
  const detailRef = useRef<HTMLDivElement | null>(null);
  // info 定位序号：请求被消费后触发一次滚动到详情
  const [locateToken, setLocateToken] = useState(0);
  // info 待处理的官方条目深链请求（设置页未开或不在本页时由导航层暂存）
  const pendingItem = useSyncExternalStore(
    subscribeDshOfficialItem,
    getPendingDshOfficialItem,
    getPendingDshOfficialItem,
  );

  // info 官方条目清单（标题随语言切换重译）
  const items = useMemo<OfficialItemEntry[]>(() => {
    void version;
    void t;
    const seen = new Set<string>();
    const result: OfficialItemEntry[] = [];
    for (const registration of pluginSlotRegistry.list('plugins.item')) {
      const id = registration.entryId ?? registration.cellKey;
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      result.push({
        id,
        pluginId: registration.pluginId,
        title: resolvePluginSlotTitle(registration.meta) ?? id,
      });
    }
    return result;
  }, [version, t]);

  // info 当前选中条目（被注销时自动回落列表）
  const activeItem = useMemo(
    () => (activeItemId ? items.find((item) => item.id === activeItemId) ?? null : null),
    [activeItemId, items],
  );

  // info 当前条目被注销时回落列表：留出短暂宽限期，避免插件重装配瞬态空清单把已打开的详情关掉
  useEffect(() => {
    if (!activeItemId || activeItem) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setActiveItemId((current) => (current === activeItemId ? null : current));
    }, 1200);
    return () => {
      clearTimeout(timer);
    };
  }, [activeItemId, activeItem]);

  // info 官方条目深链：消费导航请求并切换到对应条目；已在该条目时给出可见反馈
  useEffect(() => {
    if (!pendingItem) {
      return;
    }
    const target = items.find((item) => item.id === pendingItem.itemId);
    if (!target) {
      return;
    }
    const alreadyActive = activeItemId === pendingItem.itemId;
    setActiveItemId(pendingItem.itemId);
    setLocateToken(pendingItem.token);
    consumeDshOfficialItem(pendingItem.token);
    if (alreadyActive) {
      void message.info(t('settings.plugins.officialItemAlreadyOpen', { title: target.title }));
    }
  }, [activeItemId, items, pendingItem, t]);

  // info 每次官方条目定位请求后把详情滚入视野（详情位于已安装插件列表之后）
  useEffect(() => {
    if (!locateToken || !activeItemId) {
      return;
    }
    detailRef.current?.scrollIntoView({ block: 'start' });
  }, [activeItemId, locateToken]);

  // info 监听插件导航打开请求（pluginNavigation.openItem('ui-cua') → 直达详情）
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    /** 自定义事件处理：匹配官方条目则展开详情 */
    const handleOpen = (event: Event): void => {
      const detail = (event as CustomEvent<{ sectionId?: unknown }>).detail;
      const sectionId = typeof detail?.sectionId === 'string' ? detail.sectionId : '';
      if (!sectionId) {
        return;
      }
      if (items.some((item) => item.id === sectionId)) {
        setActiveItemId(sectionId);
      }
    };
    window.addEventListener(PLUGIN_SETTINGS_OPEN_EVENT, handleOpen);
    return () => {
      window.removeEventListener(PLUGIN_SETTINGS_OPEN_EVENT, handleOpen);
    };
  }, [items]);

  // info 插件条目槽位上下文（无会话绑定，与插件管理面板口径一致）
  const slotContext = useMemo<PluginSlotContext>(
    () => ({ threadId: null, workspaceRoot: null, activeWorkflowId: null, t }),
    [t],
  );

  /** 返回列表态 */
  const handleBack = useCallback(() => {
    setActiveItemId(null);
  }, []);

  /** 展开指定条目详情 */
  const handleOpen = useCallback((id: string) => {
    setActiveItemId(id);
  }, []);

  if (items.length === 0) {
    return null;
  }

  // info 详情态：返回按钮 + 标题 + 头部控制 + page 视图
  if (activeItem) {
    return (
      <DetailBody ref={detailRef} data-official-item-detail={activeItem.id}>
        <DetailHeader>
          <BackButton type="button" onClick={handleBack}>
            {t('common.back')}
          </BackButton>
          <DetailTitle>{activeItem.title}</DetailTitle>
          <ItemActions>
            <PluginSlotOutlet
              slotId="plugins.item.control"
              context={slotContext}
              entryKey={activeItem.id}
            />
          </ItemActions>
        </DetailHeader>
        <PluginSlotOutlet
          slotId="plugins.item"
          context={slotContext}
          only={activeItem.id}
          ownerProps={{ view: 'page' }}
        />
      </DetailBody>
    );
  }

  // info 列表态：逐条展示标题 + 摘要 + 控件 + 详情入口
  return (
    <Section data-official-items>
      <SectionTitle>{t('settings.plugins.officialItemsTitle')}</SectionTitle>
      <SectionDesc>{t('settings.plugins.officialItemsDesc')}</SectionDesc>
      <ItemList>
        {items.map((item) => {
          // info 仅自动电脑操作卡片采用宽预览布局：配置和开关上移到标题右侧，预览图占满卡片内容宽度
          const isWidePreview = item.id === 'ui-cua';
          // info 条目标题与说明
          const info = (
            <>
              <ItemTitle>{item.title}</ItemTitle>
              <ItemSummary>
                <PluginSlotOutlet
                  slotId="plugins.item"
                  context={slotContext}
                  only={item.id}
                  ownerProps={{ view: 'summary' }}
                />
              </ItemSummary>
            </>
          );
          // info 配置入口与插件控制（配置按钮、开关）
          const actions = (
            <ItemActions>
              <button
                type="button"
                className="ref-settings-plugins-marketplace-action-btn"
                onClick={() => handleOpen(item.id)}
                title={t('settings.plugins.config.open')}
              >
                {t('settings.plugins.config.open')}
              </button>
              <PluginSlotOutlet
                slotId="plugins.item.control"
                context={slotContext}
                entryKey={item.id}
              />
            </ItemActions>
          );
          // info 插件预览图
          const preview = (
            <PluginSlotOutlet
              slotId="plugins.item.preview"
              context={slotContext}
              entryKey={item.id}
            />
          );
          if (isWidePreview) {
            return (
              <WidePreviewCard
                key={item.id}
                data-official-item={item.id}
                data-official-item-wide-preview
              >
                <ItemHeader>
                  <ItemInfo>{info}</ItemInfo>
                  {actions}
                </ItemHeader>
                {preview}
              </WidePreviewCard>
            );
          }
          return (
            <ItemCard key={item.id} data-official-item={item.id}>
              <ItemInfo>
                {info}
                {preview}
              </ItemInfo>
              {actions}
            </ItemCard>
          );
        })}
      </ItemList>
    </Section>
  );
}

export default DshOfficialItemsSection;
