import React, { useCallback, useMemo } from 'react';
import { Lightning, MonitorOne } from '@icon-park/react';
import styled from 'styled-components';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Color } from '../../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import type { AIKKControlTileModel } from '../types';

/* 组件入参 */
type AIKKControlTileProps = {
  kkOrb: AIKKControlTileModel;
};

/* 卡片容器 */
const TileShell = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 12px;
  background: ${Color.EdgeWhiteAlpha10};
  transition: background 0.2s ease;

  &:hover {
    background: ${Color.EdgeWhiteAlpha18};
  }
`;

/* 标题行 */
const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

/* 标题左侧 */
const TitleWrap = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
`;

/* 标题文案 */
const TitleText = styled.span`
  color: var(--theme-text-primary);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;

/* 状态网格 */
const StatusGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
`;

/* 状态项 */
const StatusItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

/* 状态标签 */
const StatusLabel = styled.span`
  color: var(--theme-text-tertiary);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Regular};
`;

/* 状态值 */
const StatusValue = styled.span`
  overflow: hidden;
  color: var(--theme-text-primary);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 提示文案 */
const HintText = styled.div`
  color: ${Color.Warning};
  font-size: ${FontSize.Small};
  line-height: 18px;
`;

/* 操作行 */
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* KK 桌面助手控制卡片 */
export const AIKKControlTile: React.FC<AIKKControlTileProps> = ({ kkOrb }) => {
  /* 开关按钮文字 */
  const toggleText = useMemo(() => {
    return kkOrb.enabled ? '关闭' : '开启';
  }, [kkOrb.enabled]);

  /* 开关按钮样式 */
  const toggleButtonClassName = useMemo(() => {
    return `p-2 rounded-full transition-colors cursor-pointer ${
      kkOrb.enabled ? 'bg-blue-500 text-white' : 'bg-white/10 hover:bg-white/20'
    }`;
  }, [kkOrb.enabled]);

  /* 开关按钮点击 */
  const onToggle = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      void kkOrb.onToggle();
    },
    [kkOrb],
  );

  /* 显示按钮点击 */
  const onShow = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      void kkOrb.onShow();
    },
    [kkOrb],
  );

  return (
    <TileShell>
      <HeaderRow>
        <TitleWrap>
          <IconPack
            Comp={Lightning}
            size={16}
            color={kkOrb.enabled ? Color.Primary : 'var(--theme-text-primary)'}
          />
          <TitleText>KK 桌面助手</TitleText>
        </TitleWrap>
        <ActionRow>
          <div
            onClick={onToggle}
            className={`${toggleButtonClassName}${kkOrb.disabled ? ' pointer-events-none opacity-50' : ''}`}
            title={toggleText}
            aria-label={toggleText}
          >
            <IconPack
              Comp={Lightning}
              size={16}
              color={kkOrb.enabled ? 'white' : 'var(--theme-text-primary)'}
            />
          </div>
          {kkOrb.enabled && (
            <div
              onClick={onShow}
              className={`p-2 rounded-full transition-colors cursor-pointer bg-white/10 hover:bg-white/20${kkOrb.disabled ? ' pointer-events-none opacity-50' : ''}`}
              title="前台显示"
              aria-label="前台显示"
            >
              <IconPack
                Comp={MonitorOne}
                size={16}
                color="var(--theme-text-primary)"
              />
            </div>
          )}
        </ActionRow>
      </HeaderRow>

      <StatusGrid>
        <StatusItem>
          <StatusLabel>网关</StatusLabel>
          <StatusValue>{kkOrb.gatewayLabel}</StatusValue>
        </StatusItem>
        <StatusItem>
          <StatusLabel>智能体</StatusLabel>
          <StatusValue>{kkOrb.agentLabel}</StatusValue>
        </StatusItem>
        <StatusItem>
          <StatusLabel>桌面</StatusLabel>
          <StatusValue>{kkOrb.desktopLabel}</StatusValue>
        </StatusItem>
      </StatusGrid>

      {kkOrb.hintText && <HintText>{kkOrb.hintText}</HintText>}
    </TileShell>
  );
};
