import React, { useMemo } from 'react';
import { DLNADevice } from '../../../../apis/dlna';
import { DLNAFavoriteDevice } from '../../types';
import { MobileRemoteEntry } from '../MobileRemoteEntry';
import {
  Panel,
  PanelHeader,
  HeaderActions,
  Title,
  ActionButton,
  PanelBody,
  SectionBlock,
  SectionTitle,
  DeviceCard,
  DeviceTopRow,
  DeviceName,
  DeviceMeta,
  TagGroup,
  Tag,
  StateTag,
  RemoveButton,
  EmptyState,
} from './styled';

export type DevicePanelProps = {
  deviceList: DLNADevice[];
  favoriteDevices: DLNAFavoriteDevice[];
  checkingFavoriteDeviceLocation?: string;
  selectedDeviceLocation?: string;
  loading?: boolean;
  onReload: () => void;
  onSelectDevice: (device: DLNADevice) => void;
  onSelectFavoriteDevice: (device: DLNAFavoriteDevice) => Promise<void>;
  onRemoveFavoriteDevice: (deviceLocation: string) => void;
  onClearOfflineFavoriteDevices: () => void;
};

/* 格式化最后使用时间 */
const formatLastUsedAt = (lastUsedAt: number) => new Date(lastUsedAt).toLocaleString();

export const DevicePanel: React.FC<DevicePanelProps> = ({
  deviceList,
  favoriteDevices,
  checkingFavoriteDeviceLocation,
  selectedDeviceLocation,
  loading,
  onReload,
  onSelectDevice,
  onSelectFavoriteDevice,
  onRemoveFavoriteDevice,
  onClearOfflineFavoriteDevices,
}) => {
  /* 扫描中或无设备时的提示文案 */
  const emptyHint = useMemo(() => {
    if (loading) {
      return '正在扫描局域网设备';
    }
    if (!deviceList.length) {
      return '未发现在线设备，请点击右上角重新扫描';
    }
    return '';
  }, [deviceList.length, loading]);

  /* 常用设备为空时的提示文案 */
  const favoriteEmptyHint = useMemo(() => {
    if (favoriteDevices.length > 0) {
      return '';
    }
    return '这里会自动保存你最近使用过的设备，点击即可先检测在线状态再投送';
  }, [favoriteDevices.length]);

  /* 在线设备地址集合 */
  const onlineLocationSet = useMemo(
    () => new Set(deviceList.map((device) => device.location)),
    [deviceList],
  );

  /* 离线常用设备数量 */
  const offlineFavoriteCount = useMemo(
    () => favoriteDevices.filter((device) => !onlineLocationSet.has(device.location)).length,
    [favoriteDevices, onlineLocationSet],
  );

  return (
    <Panel>
      <PanelHeader>
        <Title>设备列表</Title>
        <HeaderActions>
          <MobileRemoteEntry />
          <ActionButton onClick={onClearOfflineFavoriteDevices} disabled={!offlineFavoriteCount}>
            清理离线 {offlineFavoriteCount ? `(${offlineFavoriteCount})` : ''}
          </ActionButton>
          <ActionButton onClick={onReload}>重新扫描</ActionButton>
        </HeaderActions>
      </PanelHeader>
      <PanelBody>
        <SectionBlock>
          <SectionTitle>常用设备</SectionTitle>
          {favoriteDevices.map((device) => {
            const checking = checkingFavoriteDeviceLocation === device.location;
            const isOnline = onlineLocationSet.has(device.location);
            return (
              <DeviceCard
                key={device.location}
                selected={selectedDeviceLocation === device.location}
                disabled={checking}
                onClick={() => void onSelectFavoriteDevice(device)}
              >
                <DeviceTopRow>
                  <DeviceName>{device.name}</DeviceName>
                  <RemoveButton
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemoveFavoriteDevice(device.location);
                    }}
                  >
                    移除
                  </RemoveButton>
                </DeviceTopRow>
                <DeviceMeta>{checking ? '正在检测设备在线状态' : device.ip}</DeviceMeta>
                <DeviceMeta>最近使用 {formatLastUsedAt(device.lastUsedAt)}</DeviceMeta>
                <TagGroup>
                  <Tag>{device.supportsPlaylist ? '播放列表' : '单视频'}</Tag>
                  <Tag>{device.supportsVolume ? '音量' : '无音量'}</Tag>
                  <StateTag $online={checking ? undefined : isOnline}>
                    {checking ? '检测中' : isOnline ? '在线' : '离线'}
                  </StateTag>
                  <Tag>{checking ? '请稍候' : `常用 ${device.useCount} 次`}</Tag>
                </TagGroup>
              </DeviceCard>
            );
          })}
          {favoriteEmptyHint ? <EmptyState>{favoriteEmptyHint}</EmptyState> : null}
        </SectionBlock>
        <SectionBlock>
          <SectionTitle>已发现设备</SectionTitle>
          {deviceList.map((device) => (
            <DeviceCard
              key={device.location}
              selected={selectedDeviceLocation === device.location}
              onClick={() => onSelectDevice(device)}
            >
              <DeviceName>{device.name}</DeviceName>
              <DeviceMeta>{device.ip}</DeviceMeta>
              <TagGroup>
                <Tag>{device.supportsPlaylist ? '播放列表' : '单视频'}</Tag>
                <Tag>{device.supportsVolume ? '音量' : '无音量'}</Tag>
                <StateTag $online>在线</StateTag>
              </TagGroup>
            </DeviceCard>
          ))}
          {emptyHint ? <EmptyState>{emptyHint}</EmptyState> : null}
        </SectionBlock>
      </PanelBody>
    </Panel>
  );
};
