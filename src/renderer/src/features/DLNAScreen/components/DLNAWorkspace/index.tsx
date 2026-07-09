import React, { useMemo } from 'react';
import styled from 'styled-components';
import { DevicePanel } from '../DevicePanel';
import { SessionHeader } from '../SessionHeader';
import { CastModePanel } from '../CastModePanel';
import { CollectionPanel } from '../CollectionPanel';
import { MediaPanel } from '../MediaPanel';
import { PlaybackPanel } from '../PlaybackPanel';
import { UploadConfigPanel } from '../UploadConfigPanel';
import { useDLNASession } from '../../hooks/useDLNASession';
import { Color } from '../../../../styles/Color';

export const DLNAWorkspace = () => {
  const session = useDLNASession();

  /* 播放状态文本 */
  const playbackStateText = useMemo(() => {
    return session.playbackStatus?.transportInfo.CurrentTransportState;
  }, [session.playbackStatus]);

  /* 是否已选中设备（统一禁用判断） */
  const isDeviceSelected = !!session.selectedDeviceLocation;

  return (
    <Wrapper>
      <DeviceRail>
        <DevicePanel
          deviceList={session.deviceList}
          favoriteDevices={session.favoriteDevices}
          checkingFavoriteDeviceLocation={session.checkingFavoriteDeviceLocation}
          selectedDeviceLocation={session.selectedDeviceLocation}
          loading={session.loading.discover || session.loading.refresh || session.loading.booting}
          onReload={() => void session.onReloadDevices()}
          onSelectDevice={session.onSelectDevice}
          onSelectFavoriteDevice={session.onSelectFavoriteDevice}
          onRemoveFavoriteDevice={session.onRemoveFavoriteDevice}
          onClearOfflineFavoriteDevices={session.onClearOfflineFavoriteDevices}
        />
      </DeviceRail>
      <MainRail>
        <SessionHeader
          device={session.selectedDevice}
          playbackState={playbackStateText}
          volume={session.volume}
          playlistStatus={session.playlistStatus}
        />
        <ModeArea>
          <CastModePanel
            castMode={session.castMode}
            disabled={!isDeviceSelected}
            onSelectMode={session.onSelectMode}
          />
        </ModeArea>
        <UploadConfigPanel />
        <ContentGrid>
          {session.castMode === 'collection' ? (
            <CollectionPanel
              collections={session.collections}
              selectedCollectionId={session.selectedCollectionId}
              selectedCollectionVideos={session.selectedCollectionVideos}
              onSelectCollection={session.onSelectCollection}
              onCastCollection={async () => session.onCastCollection()}
              loading={session.loading.cast}
              disabled={!isDeviceSelected}
              supportsPlaylist={session.selectedDevice?.supportsPlaylist}
            />
          ) : null}
          {session.castMode === 'single' ? (
            <MediaPanel
              mediaPath={session.mediaPath}
              onMediaPathChange={session.onMediaPathChange}
              onCastSingle={session.onCastSingle}
              disabled={!isDeviceSelected}
              loading={session.loading.cast}
            />
          ) : null}
          {session.castMode === 'control' ? (
            <PlaybackPanel
              playbackState={session.playbackStatus}
              volume={session.volume}
              supportsVolume={session.selectedDevice?.supportsVolume}
              onPlaybackAction={session.onPlaybackAction}
              onNextTrack={session.onNextTrack}
              onPrevTrack={session.onPrevTrack}
              onSetVolume={session.onSetVolume}
              onRefreshSession={session.onRefreshSession}
              playlistStatus={session.playlistStatus}
              disabled={!isDeviceSelected}
            />
          ) : null}
        </ContentGrid>
      </MainRail>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  gap: 18px;
  min-height: 100%;
  padding: 18px;
  background: ${Color.BackgroundSecondary};

  @media (max-width: 1200px) {
    grid-template-columns: 1fr;
  }
`;

const DeviceRail = styled.div`
  min-height: 0;
`;

const MainRail = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
`;

const ModeArea = styled.div`
  padding: 2px 0;
`;

const ContentGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(1, minmax(0, 1fr));
  gap: 16px;
`;
