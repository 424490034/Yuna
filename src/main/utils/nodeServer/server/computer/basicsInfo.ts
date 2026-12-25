import si from 'systeminformation';
import { LogicFuncProps } from '../../router';
import { getCachedSystemInfo } from './systemInfoCache';

// info 默认的si.get查询配置
const DEFAULT_SI_CONFIG = {
  system: 'manufacturer,model,version',
  cpu: 'brand',
  memLayout: 'manufacturer,size',
  battery: 'maxCapacity,model,manufacturer,voltage',
};

// info si.get支持的配置键
type SiGetConfigKey =
  | 'system'
  | 'bios'
  | 'baseboard'
  | 'chassis'
  | 'cpu'
  | 'cpuFlags'
  | 'cpuCache'
  | 'cpuCurrentSpeed'
  | 'cpuTemperature'
  | 'diskLayout'
  | 'blockDevices'
  | 'disksIO'
  | 'fsSize'
  | 'fsOpenFiles'
  | 'fsStats'
  | 'graphics'
  | 'mem'
  | 'memLayout'
  | 'networkInterfaces'
  | 'networkStats'
  | 'networkConnections'
  | 'networkInterfaceDefault'
  | 'networkGatewayDefault'
  | 'osInfo'
  | 'battery'
  | 'processes'
  | 'users'
  | 'versions'
  | 'wifiInterfaces'
  | 'wifiConnections'
  | 'wifiNetworks'
  | 'bluetoothDevices'
  | 'usb'
  | 'printer'
  | 'audio'
  | 'time'
  | 'shell'
  | 'uuid'
  | 'currentLoad'
  | 'fullLoad'
  | 'inetLatency'
  | 'vboxInfo';

// info si.get配置对象类型
export type SiGetConfig = Partial<Record<SiGetConfigKey, string>>;

// info 请求参数类型
type ComputerBasicsInfoRequest = {
  // info si.get的配置对象，不传则使用默认配置
  siConfig?: SiGetConfig;
};

type ComputerBasicsInfoProps = LogicFuncProps<
  unknown,
  ComputerBasicsInfoRequest
>;

export default async (requestData?: ComputerBasicsInfoProps) => {
  // info 从请求体中获取siConfig，若未传入则使用默认配置
  const siConfig =
    requestData?.requestBody?.body?.siConfig ?? DEFAULT_SI_CONFIG;

  const getAllData = await getCachedSystemInfo({
    key: `computer:basics:${JSON.stringify(siConfig)}`,
    ttlMs: 5 * 60 * 1000,
    loader: () => si.get(siConfig),
  });

  return getAllData;
};
