import { ReloadOutlined } from '@ant-design/icons';
import { Button, Tag } from 'antd';
import { DeviceName, HeroCard, HeroMeta, MutedText, TagRow } from '../styled';
import type { DLNADevice } from '../../../../../apis/dlna';
import type { RemoteThemePalette } from '../types';

/** 设备摘要属性 */
type DeviceSummaryProps = {
  palette: RemoteThemePalette;
  selectedDevice?: DLNADevice;
  renewText: string;
  loading: boolean;
  deviceLoading: boolean;
  onRefresh: () => void;
};

/** 当前设备摘要 */
export const DeviceSummary = ({
  palette,
  selectedDevice,
  renewText,
  loading,
  deviceLoading,
  onRefresh,
}: DeviceSummaryProps) => (
  <HeroCard $palette={palette}>
    <HeroMeta>
      <MutedText $palette={palette}>{renewText}</MutedText>
      <DeviceName $palette={palette}>{selectedDevice?.name ?? (loading ? '正在连接...' : '暂无可用设备')}</DeviceName>
      <MutedText $palette={palette}>{selectedDevice?.ip ?? '请先在桌面端配置连接码并完成连接'}</MutedText>
      <TagRow>
        <Tag color={selectedDevice?.supportsPlaylist ? 'blue' : 'default'}>
          {selectedDevice?.supportsPlaylist ? '播放列表' : '单视频'}
        </Tag>
        <Tag color={selectedDevice?.supportsVolume ? 'green' : 'default'}>
          {selectedDevice?.supportsVolume ? '音量控制' : '无音量'}
        </Tag>
      </TagRow>
    </HeroMeta>
    <Button icon={<ReloadOutlined />} loading={loading || deviceLoading} onClick={onRefresh}>
      刷新
    </Button>
  </HeroCard>
);
