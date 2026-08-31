// info DevicePicker：设备选择浮层（对齐 VS Code showDevicePicker QuickPick 交互）
// info 定位：主进程 select-usb-device 等事件触发后推送 device-request，本组件展示候选列表；
// info 用户点选 → selectDevice op 回传 deviceId；取消/关闭 → 回传空值由主进程 callback 取消请求。
// info 置于 Content 层渲染（EdgeWebView 容器 display:none 时浮层仍可见）

import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

// info 设备候选（对齐主进程 BrowserDeviceCandidate 数据契约）
export interface BrowserDeviceCandidate {
  deviceId: string;
  label: string;
  detail?: string;
}

// info 设备选择请求负载（对齐主进程 device-request 事件 payload）
export interface DeviceRequestPayload {
  deviceType: 'usb' | 'serial' | 'hid' | 'bluetooth';
  requestId: string;
  devices: BrowserDeviceCandidate[];
}

/**
 * DevicePicker 组件属性
 */
interface DevicePickerProps {
  /** 当前设备选择请求（null 时隐藏） */
  request: DeviceRequestPayload | null;

  /** 用户选中设备（deviceId 可为空串表示取消） */
  onSelect: (deviceId: string) => void;

  /** 关闭浮层（等价取消） */
  onClose: () => void;
}

// info 设备类型中文标题映射
const DEVICE_TYPE_LABELS: Record<DeviceRequestPayload['deviceType'], string> = {
  usb: 'USB 设备',
  serial: '串口设备',
  hid: 'HID 设备',
  bluetooth: '蓝牙设备',
};

/**
 * 遮罩层
 */
const PickerMask = styled.div`
  position: absolute;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 96px;
  background: transparent;
`;

/**
 * 浮层面板（QuickPick 风格：顶部输入提示 + 列表）
 */
const PickerPanel = styled.div`
  width: 420px;
  max-height: 320px;
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  background: ${Color.BackgroundPrimary};
  border: 1px solid ${Color.BorderColor};
  box-shadow: 0 8px 32px ${Color.CardShadow};
  overflow: hidden;
`;

/**
 * 标题栏
 */
const PickerHeader = styled.div`
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 600;
  color: ${Color.TextColor};
  border-bottom: 1px solid ${Color.BorderColor};
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

/**
 * 关闭按钮
 */
const PickerCloseButton = styled.button`
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: ${Color.TextGray};
  font-size: 16px;
  cursor: pointer;

  &:hover {
    background: ${Color.DisableBackground};
    color: ${Color.TextColor};
  }
`;

/**
 * 候选列表
 */
const DeviceList = styled.div`
  flex: 1;
  overflow-y: auto;
`;

/**
 * 单个候选项
 */
const DeviceItem = styled.button`
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 14px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;

  &:hover {
    background: ${Color.DisableBackground};
  }
`;

/**
 * 候选名称
 */
const DeviceLabel = styled.span`
  font-size: 13px;
  color: ${Color.TextColor};
`;

/**
 * 候选详情
 */
const DeviceDetail = styled.span`
  font-size: 12px;
  color: ${Color.TextGray};
`;

/**
 * 空状态提示（扫描中/无设备）
 */
const EmptyHint = styled.div`
  padding: 20px 14px;
  font-size: 13px;
  color: ${Color.TextGray};
  text-align: center;
`;

/**
 * 设备选择浮层组件
 */
export const DevicePicker = memo<DevicePickerProps>(
  ({ request, onSelect, onClose }) => {
    // info 候选列表镜像（device-list-update 热插拔刷新时更新）
    const [devices, setDevices] = useState<BrowserDeviceCandidate[]>([]);

    // info 请求变化时同步候选列表
    useEffect(() => {
      setDevices(request?.devices ?? []);
    }, [request]);

    // info Esc 关闭 = 取消请求（对齐 QuickPick onDidHide → selectDevice(requestId, null)）
    useEffect(() => {
      if (!request) {
        return;
      }
      const handleKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onSelect('');
        }
      };
      document.addEventListener('keydown', handleKeyDown, true);
      return () => {
        document.removeEventListener('keydown', handleKeyDown, true);
      };
    }, [request, onSelect]);

    // info 标题文案（设备类型 + 空状态提示）
    const headerText = useMemo(() => {
      if (!request) {
        return '';
      }
      return `选择${DEVICE_TYPE_LABELS[request.deviceType]}`;
    }, [request]);

    // info 候选项点击（透传 deviceId）
    const handleItemClick = useCallback(
      (deviceId: string) => {
        onSelect(deviceId);
      },
      [onSelect],
    );

    if (!request) {
      return null;
    }

    return (
      // info data-edge-overlay：浮层遮挡检测标记（原生视图隐藏让位，见 utils/overlayDetector.ts）
      <PickerMask data-edge-overlay="device-picker">
        <PickerPanel>
          <PickerHeader>
            <span>{headerText}</span>
            <PickerCloseButton onClick={onClose}>×</PickerCloseButton>
          </PickerHeader>
          <DeviceList>
            {devices.length === 0 ? (
              <EmptyHint>正在扫描设备，未发现可用设备…</EmptyHint>
            ) : (
              devices.map((device) => (
                <DeviceItem
                  key={device.deviceId}
                  onClick={() => handleItemClick(device.deviceId)}
                >
                  <DeviceLabel>{device.label}</DeviceLabel>
                  {device.detail ? (
                    <DeviceDetail>{device.detail}</DeviceDetail>
                  ) : null}
                </DeviceItem>
              ))
            )}
          </DeviceList>
        </PickerPanel>
      </PickerMask>
    );
  },
);

DevicePicker.displayName = 'DevicePicker';
