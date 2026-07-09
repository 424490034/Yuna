import { Button, Drawer, Empty, List, Space } from 'antd';
import type { DLNADevice } from '../../../../../apis/dlna';

/** 设备抽屉属性 */
type DeviceDrawerProps = {
  open: boolean;
  deviceList: DLNADevice[];
  selectedDeviceLocation?: string;
  deviceLoading: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onSelectDevice: (deviceLocation: string) => void;
};

/** 设备选择抽屉 */
export const DeviceDrawer = ({
  open,
  deviceList,
  selectedDeviceLocation,
  deviceLoading,
  onClose,
  onRefresh,
  onSelectDevice,
}: DeviceDrawerProps) => (
  <Drawer title="选择设备" open={open} onClose={onClose} placement="bottom" height="78%">
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Button block loading={deviceLoading} onClick={onRefresh}>
        重新扫描设备
      </Button>
      <List
        dataSource={deviceList}
        locale={{ emptyText: <Empty description="暂无可用设备" /> }}
        renderItem={(device) => (
          <List.Item
            actions={[
              <Button key="select" type={device.location === selectedDeviceLocation ? 'primary' : 'default'} onClick={() => onSelectDevice(device.location)}>
                {device.location === selectedDeviceLocation ? '已选中' : '选择'}
              </Button>,
            ]}
          >
            <List.Item.Meta
              title={device.name}
              description={`${device.ip} · ${device.supportsPlaylist ? '播放列表' : '单视频'} · ${device.supportsVolume ? '支持音量' : '无音量'}`}
            />
          </List.Item>
        )}
      />
    </Space>
  </Drawer>
);
