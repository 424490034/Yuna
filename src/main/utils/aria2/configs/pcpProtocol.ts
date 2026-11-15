import { isIP } from 'node:net';

/** PCP 服务端口 */
export const PCP_SERVER_PORT = 5351;
/** PCP 协议版本 */
export const PCP_VERSION = 2;
/** PCP MAP 操作码 */
export const PCP_MAP_OPCODE = 1;
/** PCP 响应标志位 */
export const PCP_RESPONSE_FLAG = 0x80;
/** PCP 分配成功 */
export const PCP_SUCCESS = 0;
/** TCP 协议号 */
export const PCP_PROTOCOL_TCP = 6;
/** UDP 协议号 */
export const PCP_PROTOCOL_UDP = 17;

/** PCP 协议错误 */
export class PcpError extends Error {
  constructor(
    message: string,
    readonly resultCode: number,
  ) {
    super(message);
    this.name = 'PcpError';
  }
}

/** PCP MAP 请求参数 */
export interface PcpMapRequest {
  /** 客户端地址 */
  clientIp: string;
  /** 12 字节随机数 */
  nonce: Buffer;
  /** 协议号 */
  protocol: number;
  /** 内部端口 */
  internalPort: number;
  /** 建议外部端口 */
  suggestedExternalPort: number;
  /** 生命周期（秒） */
  lifetime: number;
}

/** PCP MAP 响应 */
export interface PcpMapResponse {
  /** 生命周期（秒） */
  lifetime: number;
  /** 外部端口 */
  externalPort: number;
  /** 外部地址 */
  externalIp: string;
}

/** 将 IPv4 转为 PCP 使用的 IPv4-mapped IPv6 */
const writeMappedIpv4 = (
  buffer: Buffer,
  offset: number,
  ip: string,
): boolean => {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return false;
  }
  const octets = parts.map((part) => Number(part));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }
  buffer.fill(0, offset, offset + 10);
  buffer[offset + 10] = 0xff;
  buffer[offset + 11] = 0xff;
  octets.forEach((octet, index) => {
    buffer[offset + 12 + index] = octet;
  });
  return true;
};

/** 将 IPv6 地址写入 16 字节 */
const writeIpv6 = (buffer: Buffer, offset: number, ip: string): boolean => {
  const normalized = ip.trim().toLowerCase();
  const parts = normalized.split('::');
  if (parts.length > 2) {
    return false;
  }
  const split = (value: string): string[] =>
    value.length > 0 ? value.split(':') : [];
  const head = split(parts[0]);
  const tail = parts.length === 2 ? split(parts[1]) : [];
  const groups =
    parts.length === 2
      ? [
          ...head,
          ...Array.from(
            { length: 8 - head.length - tail.length },
            () => '0',
          ),
          ...tail,
        ]
      : head;
  if (groups.length !== 8) {
    return false;
  }
  for (let index = 0; index < groups.length; index += 1) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[index])) {
      return false;
    }
    buffer.writeUInt16BE(Number.parseInt(groups[index], 16), offset + index * 2);
  }
  return true;
};

/** 将地址写入 16 字节 */
export const writePcpAddress = (
  buffer: Buffer,
  offset: number,
  ip: string,
): boolean => {
  if (isIP(ip) === 4) {
    return writeMappedIpv4(buffer, offset, ip);
  }
  if (isIP(ip) === 6) {
    return writeIpv6(buffer, offset, ip);
  }
  return false;
};

/** 将 16 字节地址转换为文本 */
export const readPcpAddress = (buffer: Buffer, offset: number): string => {
  const bytes = buffer.subarray(offset, offset + 16);
  const mapped =
    bytes.subarray(0, 10).every((byte) => byte === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff;
  if (mapped) {
    return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
  }
  const groups: string[] = [];
  for (let index = 0; index < 8; index += 1) {
    groups.push(bytes.readUInt16BE(index * 2).toString(16));
  }
  return groups.join(':');
};

/** 构建 PCP MAP 请求 */
export const buildPcpMapRequest = (request: PcpMapRequest): Buffer => {
  if (request.nonce.length !== 12) {
    throw new Error('PCP nonce must be 12 bytes');
  }
  const buffer = Buffer.alloc(60);
  buffer[0] = PCP_VERSION;
  buffer[1] = PCP_MAP_OPCODE;
  buffer.writeUInt32BE(request.lifetime, 4);
  if (!writePcpAddress(buffer, 8, request.clientIp)) {
    throw new Error(`Invalid PCP client address: ${request.clientIp}`);
  }
  request.nonce.copy(buffer, 24);
  buffer[36] = request.protocol;
  buffer.writeUInt16BE(request.internalPort, 40);
  buffer.writeUInt16BE(request.suggestedExternalPort, 42);
  return buffer;
};

/** PCP 结果码说明 */
const resultMessage = (code: number): string => {
  switch (code) {
    case 1:
      return 'PCP 版本不受支持';
    case 2:
      return 'PCP 未授权';
    case 3:
      return 'PCP 请求格式错误';
    case 4:
      return 'PCP 操作码不受支持';
    case 5:
      return 'PCP 选项不受支持';
    case 6:
      return 'PCP 选项格式错误';
    case 7:
      return 'PCP 网络故障';
    case 8:
      return 'PCP 资源不足';
    case 9:
      return 'PCP 协议不受支持';
    case 10:
      return 'PCP 配额已用尽';
    case 11:
      return 'PCP 无法提供外部端口';
    case 12:
      return 'PCP 地址不匹配';
    case 13:
      return 'PCP 对端数量过多';
    default:
      return `PCP 请求失败，结果码 ${code}`;
  }
};

/** 解析 PCP MAP 响应 */
export const parsePcpMapResponse = (
  buffer: Buffer,
  nonce: Buffer,
): PcpMapResponse => {
  if (buffer.length < 60 || buffer[0] !== PCP_VERSION) {
    throw new Error('PCP 响应长度或版本无效');
  }
  if (buffer[1] !== (PCP_RESPONSE_FLAG | PCP_MAP_OPCODE)) {
    throw new Error('PCP 响应操作码无效');
  }
  if (!buffer.subarray(24, 36).equals(nonce)) {
    throw new Error('PCP 响应 nonce 不匹配');
  }
  const resultCode = buffer[3];
  if (resultCode !== PCP_SUCCESS) {
    throw new PcpError(resultMessage(resultCode), resultCode);
  }
  return {
    lifetime: buffer.readUInt32BE(4),
    externalPort: buffer.readUInt16BE(42),
    externalIp: readPcpAddress(buffer, 44),
  };
};
