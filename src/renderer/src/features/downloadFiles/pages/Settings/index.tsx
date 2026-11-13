import { t } from '../../i18n';
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { PanelShell } from '../../components/Shell/PanelShell';
import { DownloaderTheme } from '../../styles/tokens';
import { SETTING_CARDS } from './constants';
import type { SettingCardDef } from './constants';
import { SettingsDialog } from './components/SettingsDialog';

/** 卡片网格 */
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  align-content: start;
  flex: 1;
  min-height: 0;
  padding: 4px 0 16px;
  overflow: auto;
`;

/** 设置卡片 */
const Card = styled.button`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  min-height: 140px;
  padding: 20px;
  border: 1px solid var(--dl-border);
  border-radius: 10px;
  background: var(--dl-card);
  color: var(--dl-foreground);
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover {
    background: var(--dl-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 卡片图标 */
const CardIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 70%, transparent);
  color: var(--dl-foreground);

  & > svg {
    width: 18px;
    height: 18px;
  }
`;

/** 卡片标题 */
const CardTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 卡片描述 */
const CardDesc = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
  line-height: 1.5;
`;

/**
 * 设置页
 * @returns 设置页元素
 */
export const SettingsPage: React.FC = () => {
  const [activeCard, setActiveCard] = useState<SettingCardDef | null>(null);

  // 打开卡片
  const handleOpen = useCallback((card: SettingCardDef) => {
    setActiveCard(card);
  }, []);

  // 关闭对话框
  const handleClose = useCallback(() => {
    setActiveCard(null);
  }, []);

  return (
    <PanelShell title={t("Settings")}>
      <Grid>
        {SETTING_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Card
              key={card.id}
              type="button"
              onClick={() => handleOpen(card)}
            >
              <CardIcon>
                <Icon />
              </CardIcon>
              <CardTitle>{card.title}</CardTitle>
              <CardDesc>{card.desc}</CardDesc>
            </Card>
          );
        })}
      </Grid>
      <SettingsDialog card={activeCard} onClose={handleClose} />
    </PanelShell>
  );
};
