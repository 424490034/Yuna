/**
 * 模型设置中的本地 LLM 管理入口卡片。
 *
 * 点击图标按钮后请求主进程打开独立管理窗口，失败只显示统一提示。
 */
import type { ReactElement } from 'react';
import { useCallback, useRef, useState } from 'react';
import { Button } from 'antd';
import { ArrowRightOutlined, DesktopOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../../shared/localLlm/contracts';
import { useI18n } from '../../../../../agent-chat/src/i18n';
import { openLocalLlmWindow } from '../apis/openLocalLlmWindow';

// 入口卡片容器
const EntryCard = styled.section`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
  padding: 12px 14px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-md);
  background: var(--void-bg-1);
  color: var(--void-fg-0);
`;

// 入口图标底座
const EntryIcon = styled.span`
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--void-radius-md);
  background: var(--void-accent-soft);
  color: var(--void-accent-cool);

  svg {
    width: 18px;
    height: 18px;
  }
`;

// 入口文字区域
const EntryMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
`;

// 入口标题
const EntryTitle = styled.h3`
  margin: 0;
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-semibold);
  line-height: 1.4;
  color: var(--void-fg-0);
`;

// 入口说明
const EntryDescription = styled.p`
  margin: 0;
  font-size: var(--void-font-size-sm);
  line-height: 1.5;
  color: var(--void-fg-2);
`;

// 入口失败提示
const EntryError = styled.p`
  margin: 0;
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: var(--void-status-danger);
`;

// 模型设置中的本地 LLM 管理入口
export function LocalLlmEntryCard(): ReactElement {
  // 读取多语言文案
  const { t } = useI18n();
  // 打开请求是否进行中
  const [opening, setOpening] = useState(false);
  // 最近一次打开是否失败
  const [failed, setFailed] = useState(false);
  // 同步防重标记
  const openingRef = useRef(false);

  // 打开或聚焦本地 LLM 管理窗口
  const handleOpen = useCallback(async () => {
    if (openingRef.current) {
      return;
    }
    openingRef.current = true;
    setOpening(true);
    setFailed(false);
    try {
      await openLocalLlmWindow();
    } catch {
      setFailed(true);
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  }, []);

  // 打开按钮标题
  const openLabel = t('settings.localLlmManage.open');

  return (
    <EntryCard aria-label={t('settings.localLlmManage.title')}>
      <EntryIcon aria-hidden="true">
        <DesktopOutlined />
      </EntryIcon>
      <EntryMain>
        <EntryTitle>{t('settings.localLlmManage.title')}</EntryTitle>
        <EntryDescription>{t('settings.localLlmManage.description')}</EntryDescription>
        {failed ? <EntryError role="alert">{LOCAL_LLM_UNAVAILABLE_MESSAGE}</EntryError> : null}
      </EntryMain>
      <Button
        type="text"
        shape="circle"
        icon={<ArrowRightOutlined />}
        title={openLabel}
        aria-label={openLabel}
        loading={opening}
        disabled={opening}
        onClick={() => {
          void handleOpen();
        }}
      />
    </EntryCard>
  );
}
