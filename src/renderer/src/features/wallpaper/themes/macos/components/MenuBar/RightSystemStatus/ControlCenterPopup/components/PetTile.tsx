import React, { useCallback, useMemo } from 'react';
import { MonitorOne, Whale } from '@icon-park/react';
import styled from 'styled-components';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Color } from '../../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import type { PetControlTileModel } from '../hooks/usePetControlTile';

/* 组件入参 */
type PetTileProps = {
  pet: PetControlTileModel;
};

/* 卡片容器（WacOS cc-tile：12px 圆角 + tile 底色） */
const TileShell = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border-radius: var(--wacos-cc-tile-radius);
  background: var(--wacos-cc-tile);
  border: 1px solid var(--wacos-cc-tile-line);
  transition: background 0.2s ease;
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

/* 状态文案 */
const StatusText = styled.span`
  overflow: hidden;
  color: var(--theme-text-tertiary);
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 操作行 */
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 桌宠开关磁贴 */
export const PetTile: React.FC<PetTileProps> = ({ pet }) => {
  /* 开关按钮文字 */
  const toggleText = useMemo(() => {
    return pet.enabled ? '关闭' : '开启';
  }, [pet.enabled]);

  /* 状态文案 */
  const statusLabel = useMemo(() => {
    return pet.loading ? '操作中...' : pet.enabled ? '运行中' : '未启动';
  }, [pet.enabled, pet.loading]);

  /* 开关按钮样式（WacOS tile-on 白底深字 / tile-off） */
  const toggleButtonStyle = useMemo<React.CSSProperties>(() => {
    return {
      background: pet.enabled
        ? 'var(--wacos-cc-tile-on)'
        : 'var(--wacos-cc-tile-off)',
    };
  }, [pet.enabled]);

  /* 开关按钮点击 */
  const onToggle = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      void pet.onToggle();
    },
    [pet],
  );

  return (
    <TileShell>
      <TitleWrap>
        <IconPack
          Comp={Whale}
          size={16}
          color={pet.enabled ? Color.Primary : 'var(--theme-text-primary)'}
        />
        <TitleText>桌面宠物</TitleText>
        <StatusText>{statusLabel}</StatusText>
      </TitleWrap>
      <ActionRow>
        <div
          onClick={onToggle}
          className={`p-2 rounded-full transition-colors cursor-pointer${pet.loading ? ' pointer-events-none opacity-50' : ''}`}
          style={toggleButtonStyle}
          title={toggleText}
          aria-label={toggleText}
        >
          <IconPack
            Comp={MonitorOne}
            size={16}
            color={pet.enabled ? '#1d1d1f' : 'var(--theme-text-primary)'}
          />
        </div>
      </ActionRow>
    </TileShell>
  );
};
