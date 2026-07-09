import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { DLNADevice, PlaylistStatusSnapshot } from '../../../../apis/dlna';

export type SessionHeaderProps = {
  /** 当前选中设备 */
  device?: DLNADevice;
  /** 播放传输状态文本 */
  playbackState?: string;
  /** 当前音量 */
  volume?: number;
  /** 播放列表状态快照 */
  playlistStatus?: PlaylistStatusSnapshot;
};

export const SessionHeader: React.FC<SessionHeaderProps> = ({
  device,
  playbackState,
  volume,
  playlistStatus,
}) => {
  /* 播放列表队列摘要文本，如"队列 1/5" */
  const playlistChipText = useMemo(() => {
    if (!playlistStatus?.hasPlaylist) {
      return null;
    }
    return `队列 ${(playlistStatus.currentIndex ?? 0) + 1}/${playlistStatus.total ?? 0}`;
  }, [playlistStatus]);

  return (
    <Header>
      <HeaderMain>
        <Title>{device?.name ?? '请选择一个设备'}</Title>
        <SubTitle>{device?.location ?? '设备上下文将决定后续投送和控制动作'}</SubTitle>
      </HeaderMain>
      <MetaRow>
        <MetaChip>{device?.supportsPlaylist ? '支持播放列表' : '仅单视频'}</MetaChip>
        <MetaChip>{device?.supportsVolume ? '支持音量' : '无音量'}</MetaChip>
        <MetaChip>{playbackState ?? '未获取状态'}</MetaChip>
        <MetaChip>{typeof volume === 'number' ? `音量 ${volume}` : '音量未读取'}</MetaChip>
        {/* 播放列表队列摘要 */}
        {playlistChipText ? <PlaylistMetaChip>{playlistChipText}</PlaylistMetaChip> : null}
      </MetaRow>
    </Header>
  );
};

const Header = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
  border-radius: 20px;
  background: linear-gradient(135deg, ${Color.White} 0%, ${Color.Background} 100%);
  border: 1px solid ${Color.BorderPrimary};
  box-shadow: 0 12px 28px rgba(44, 104, 255, 0.08);
`;

const HeaderMain = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const Title = styled.h2`
  margin: 0;
  color: ${Color.TextColor};
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.Bold};
  font-family: ${FontFamily.system};
`;

const SubTitle = styled.div`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  word-break: break-all;
`;

const MetaRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

const MetaChip = styled.span`
  padding: 6px 10px;
  border-radius: 999px;
  background: ${Color.PrimaryLight};
  color: ${Color.ActionsColor};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/* 播放列表队列摘要 Chip，使用绿色背景区分 */
const PlaylistMetaChip = styled.span`
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(33, 201, 144, 0.12);
  color: ${Color.GreenOne};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;
