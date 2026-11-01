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

/* 卡片容器 */
const TileShell = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  border-radius: 12px;
  background: ${Color.EdgeWhiteAlpha10};
  transition: background 0.2s ease;

  &:hover {
    background: ${Color.EdgeWhiteAlpha18};
  }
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

  /* 开关按钮样式 */
  const toggleButtonClassName = useMemo(() => {
    return `p-2 rounded-full transition-colors cursor-pointer ${
      pet.enabled ? 'bg-blue-500 text-white' : 'bg-white/10 hover:bg-white/20'
    }`;
  }, [pet.enabled]);

  /* 开关按钮点击 */
  const onToggle = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      void pet.onToggle();
    },
    [pet],
  );

  /* 前台显示按钮点击 */
  const onShow = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      void pet.onShow();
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
          className={`${toggleButtonClassName}${pet.loading ? ' pointer-events-none opacity-50' : ''}`}
          title={toggleText}
          aria-label={toggleText}
        >
          <IconPack
            Comp={MonitorOne}
            size={16}
            color={pet.enabled ? 'white' : 'var(--theme-text-primary)'}
          />
        </div>
        {pet.enabled && (
          <div
            onClick={onShow}
            className={`p-2 rounded-full transition-colors cursor-pointer bg-white/10 hover:bg-white/20${pet.loading ? ' pointer-events-none opacity-50' : ''}`}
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
    </TileShell>
  );
};
