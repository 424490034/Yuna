/** 公共地址主机解析 */
export const publicResolveHost = async (): Promise<string[]> => [
  '93.184.216.34',
];

/** 私有地址主机解析 */
export const privateResolveHost = async (): Promise<string[]> => [
  '10.0.0.8',
];

/** 公共 IP 字面量解析 */
export const literalResolveHost = async (hostname: string): Promise<string[]> => [
  hostname,
];
