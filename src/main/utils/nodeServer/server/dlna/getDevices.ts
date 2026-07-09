import { LogicFuncProps } from '../../router';
import { DLNADevice, getDLNADevices } from '../../../dlna';

export type DLNAGetDevicesResponse = DLNADevice[];

type DLNAGetDevicesProps = LogicFuncProps<void, DLNAGetDevicesResponse>;

/**
 * 获取已发现的 DLNA 设备列表
 */
export default async function (_props: DLNAGetDevicesProps) {
  return getDLNADevices();
}
