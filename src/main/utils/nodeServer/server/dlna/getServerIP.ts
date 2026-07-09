import { LogicFuncProps } from '../../router';
import { getServerIP } from '../../../dlna';

export type DLNAGetServerIPResponse = string;

type DLNAGetServerIPProps = LogicFuncProps<void, DLNAGetServerIPResponse>;

/**
 * 获取服务端所在主机的 IP 地址
 */
export default async function (_props: DLNAGetServerIPProps) {
  return getServerIP();
}
