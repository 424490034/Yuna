import { LogicFuncProps } from '../../router';
import { DLNADevice, discoverDLNADevices } from '../../../dlna';

export type DiscoverDLNADevicesResponse = DLNADevice[];

type DiscoverDLNADevicesProps = LogicFuncProps<
  void,
  DiscoverDLNADevicesResponse
>;

/**
 * 发现网络中的 DLNA 设备
 * 使用 SSDP 协议进行设备发现
 */
export default async function (_props: DiscoverDLNADevicesProps) {
  const devices = await discoverDLNADevices();
  return devices;
}
