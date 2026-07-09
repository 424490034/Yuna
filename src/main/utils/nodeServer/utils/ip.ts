import * as os from 'os';

type NetworkInterfaceInfo = os.NetworkInterfaceInfo;

export function getLocalIP(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];

  for (const interfaceName of Object.keys(interfaces)) {
    const ifaceList = interfaces[interfaceName];
    if (!ifaceList) continue;

    for (const iface of ifaceList) {
      // 处理 IPv4 且非内部地址
      if (isIPv4(iface) && !iface.internal) {
        const address = iface.address;
        if (isPrivateIPv4(address)) {
          addresses.push(address);
        }
      }
    }
  }

  return addresses;
}

// 类型安全的 IPv4 检查
function isIPv4(iface: NetworkInterfaceInfo): boolean {
  return iface.family === 'IPv4' || (iface.family as unknown as number) === 4;
}

// 带类型校验的私有地址检测
function isPrivateIPv4(ip: string): boolean {
  const octets = ip.split('.');
  if (octets.length !== 4) return false;

  // 转换为数字并验证合法性
  const nums = octets.map((octet) => parseInt(octet, 10));
  if (nums.some((num) => Number.isNaN(num) || num < 0 || num > 255)) {
    return false;
  }

  // 私有地址段检测
  return (
    nums[0] === 10 ||
    (nums[0] === 172 && nums[1] >= 16 && nums[1] <= 31) ||
    (nums[0] === 192 && nums[1] === 168)
  );
}
