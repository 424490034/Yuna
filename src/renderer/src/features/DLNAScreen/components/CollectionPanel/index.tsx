import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Select } from '../../../../components/Form';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { VideoCollectionTypeResponse } from '../../../../apis/videoCollection';

export type CollectionPanelProps = {
  /** 视频集列表 */
  collections: VideoCollectionTypeResponse[];
  /** 当前选中的视频集 ID */
  selectedCollectionId?: number;
  /** 当前选中视频集的视频列表 */
  selectedCollectionVideos: VideoCollectionTypeResponse['videos'];
  /** 选中视频集回调 */
  onSelectCollection: (collectionId?: number) => void;
  /** 投送视频集回调 */
  onCastCollection: () => Promise<void>;
  /** 是否加载中 */
  loading?: boolean;
  /** 是否禁用操作 */
  disabled?: boolean;
  /** 设备是否支持播放列表 */
  supportsPlaylist?: boolean;
};

export const CollectionPanel: React.FC<CollectionPanelProps> = ({
  collections,
  selectedCollectionId,
  selectedCollectionVideos,
  onSelectCollection,
  onCastCollection,
  loading,
  disabled,
  supportsPlaylist,
}) => {
  const options = useMemo(
    () => collections.map((item) => ({ label: item.name, value: item.id })),
    [collections],
  );

  return (
    <Panel>
      <PanelHeader>
        <Title>视频集投送</Title>
        <HeaderRight>
          <ActionButton onClick={onCastCollection} disabled={disabled || !selectedCollectionVideos.length || !!loading}>
            开始投送
          </ActionButton>
        </HeaderRight>
      </PanelHeader>
      {/* 投送提示：不支持播放列表时展示黄色警告 */}
      {selectedCollectionVideos.length > 0 ? (
        supportsPlaylist ? (
          <CastInfoText>将投送 {selectedCollectionVideos.length} 个视频</CastInfoText>
        ) : (
          <CastWarningText>当前设备不支持播放列表，将仅投送首个视频</CastWarningText>
        )
      ) : null}
      <PanelBody>
        <Select
          value={selectedCollectionId}
          options={options}
          placeholder="选择视频集"
          onChange={onSelectCollection}
          disabled={disabled}
        />
        <VideoList>
          {selectedCollectionVideos.map((video) => (
            <VideoItem key={video.videoId}>
              <VideoName>{video.name}</VideoName>
              <VideoPath>{video.videoPath ?? '无视频路径'}</VideoPath>
            </VideoItem>
          ))}
          {!selectedCollectionVideos.length ? <EmptyState>当前视频集暂无内容</EmptyState> : null}
        </VideoList>
      </PanelBody>
    </Panel>
  );
};

const Panel = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
  border-radius: 20px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderPrimary};
  box-shadow: 0 12px 28px rgba(44, 104, 255, 0.08);
`;

const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const Title = styled.h3`
  margin: 0;
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.Bold};
  font-family: ${FontFamily.system};
  color: ${Color.TextColor};
`;

const ActionButton = styled.button`
  border: none;
  background: ${Color.ActionsColor};
  color: ${Color.White};
  border-radius: 999px;
  padding: 9px 16px;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;
  transition: transform 0.2s ease, opacity 0.2s ease;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
`;

const PanelBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
`;

const VideoList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 320px;
  overflow: auto;
`;

const VideoItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 16px;
  background: ${Color.Background};
  border: 1px solid ${Color.BorderPrimary};
`;

const VideoName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
  color: ${Color.TextColor};
`;

const VideoPath = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  word-break: break-all;
`;

const EmptyState = styled.div`
  padding: 18px 0;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  text-align: center;
`;

/* 投送按钮右侧容器 */
const HeaderRight = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 投送信息提示（支持播放列表） */
const CastInfoText = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  font-weight: ${FontWeight.Medium};
`;

/* 投送警告提示（不支持播放列表），黄色警告色 */
const CastWarningText = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.Warning};
  font-weight: ${FontWeight.Medium};
`;
