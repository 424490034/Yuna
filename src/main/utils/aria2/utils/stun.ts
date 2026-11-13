import { createSocket } from 'node:dgram';
import { randomBytes } from 'node:crypto';

/** STUN 魔术字 */
const MAGIC_COOKIE = 0x2112a442;
/** STUN 绑定响应类型 */
const BINDING_RESPONSE = 0x0101;
/** STUN 映射地址属性 */
const ATTR_MAPPED_ADDRESS = 0x0001;
/** STUN XOR 映射地址属性 */
const ATTR_XOR_MAPPED_ADDRESS = 0x0020;
/** 默认 STUN 服务 */
export const DEFAULT_STUN_SERVERS = [
  'stun.cloudflare.com:3478',
  'stun.l.google.com:19302',
  'stun.nextcloud.com:3478',
];

/** 外网地址 */
export interface StunAddress {
  /** 外网 IP */
  ip: string;
  /** 外网端口 */
  port: number;
}

/** 外网地址探测结果 */
export interface StunProbeResult extends StunAddress {
  /** 使用的 STUN 服务 */
  server: string;
  /** 探测耗时（毫秒） */
  elapsedMs: number;
}

/** STUN 服务失败明细 */
export interface StunProbeFailure {
  /** 服务地址 */
  server: string;
  /** 失败原因 */
  error: string;
}

/** 多服务 STUN 探测结果 */
export interface StunProbeCollection {
  /** 成功样本 */
  samples: StunProbeResult[];
  /** 失败明细 */
  failures: StunProbeFailure[];
  /** 总耗时（毫秒） */
  elapsedMs: number;
}

/**
 * 解析 STUN 地址属性
 * @param value 属性值
 * @param transactionId 事务标识
 * @returns 地址信息或 null
 */
const parseAddressAttribute = (
  value: Buffer,
  transactionId: Buffer,
): StunAddress | null => {
  if (value.length < 4) {
    return null;
  }
  const family = value[1];
  const port = value.readUInt16BE(2) ^ (MAGIC_COOKIE >> 16);
  if (family === 0x01 && value.length >= 8) {
    const ip = Buffer.from([
      value[4] ^ ((MAGIC_COOKIE >> 24) & 0xff),
      value[5] ^ ((MAGIC_COOKIE >> 16) & 0xff),
      value[6] ^ ((MAGIC_COOKIE >> 8) & 0xff),
      value[7] ^ (MAGIC_COOKIE & 0xff),
    ]);
    return { ip: ip.join('.'), port };
  }
  if (family === 0x02 && value.length >= 20) {
    const mask = Buffer.concat([
      Buffer.alloc(4),
      transactionId,
    ]);
    mask.writeUInt32BE(MAGIC_COOKIE, 0);
    const bytes = value.subarray(4, 20);
    const ip = Buffer.from(
      bytes.map((byte, index) => byte ^ mask[index]),
    );
    const segments: string[] = [];
    for (let offset = 0; offset < 16; offset += 2) {
      segments.push(ip.readUInt16BE(offset).toString(16));
    }
    return { ip: segments.join(':'), port };
  }
  return null;
};

/**
 * 解析普通映射地址属性
 * @param value 属性值
 * @returns 地址信息或 null
 */
const parsePlainAddressAttribute = (value: Buffer): StunAddress | null => {
  if (value.length < 8 || value[1] !== 0x01) {
    return null;
  }
  return {
    ip: `${value[4]}.${value[5]}.${value[6]}.${value[7]}`,
    port: value.readUInt16BE(2),
  };
};

/**
 * 解析 STUN 绑定响应
 * @param buffer 响应数据
 * @param transactionId 事务标识
 * @returns 外网地址或 null
 */
export const parseStunResponse = (
  buffer: Buffer,
  transactionId: Buffer,
): StunAddress | null => {
  if (buffer.length < 20) {
    return null;
  }
  if (buffer.readUInt16BE(0) !== BINDING_RESPONSE) {
    return null;
  }
  if (buffer.readUInt32BE(4) !== MAGIC_COOKIE) {
    return null;
  }
  if (!buffer.subarray(8, 20).equals(transactionId)) {
    return null;
  }

  const length = buffer.readUInt16BE(2);
  let offset = 20;
  const end = Math.min(buffer.length, 20 + length);
  let xorAddress: StunAddress | null = null;
  let plainAddress: StunAddress | null = null;

  while (offset + 4 <= end) {
    const type = buffer.readUInt16BE(offset);
    const attrLength = buffer.readUInt16BE(offset + 2);
    const valueStart = offset + 4;
    const valueEnd = valueStart + attrLength;
    if (valueEnd > buffer.length) {
      return null;
    }
    const value = buffer.subarray(valueStart, valueEnd);
    if (type === ATTR_XOR_MAPPED_ADDRESS) {
      xorAddress = parseAddressAttribute(value, transactionId);
    } else if (type === ATTR_MAPPED_ADDRESS) {
      plainAddress = parsePlainAddressAttribute(value);
    }
    offset = valueEnd + ((4 - (attrLength % 4)) % 4);
  }

  return xorAddress ?? plainAddress;
};

/**
 * 解析 STUN 服务地址
 * @param server 服务地址
 * @returns 主机与端口
 */
const parseServer = (server: string): { host: string; port: number } => {
  const [host, port] = server.split(':');
  return { host, port: Number(port || '3478') };
};

/**
 * 请求单个 STUN 服务
 * @param server 服务地址
 * @param timeoutMs 超时时间
 * @returns 外网地址
 */
const queryStunServer = (
  server: string,
  timeoutMs: number,
): Promise<StunAddress> =>
  new Promise((resolve, reject) => {
    const transactionId = randomBytes(12);
    const requestBuffer = Buffer.alloc(20);
    requestBuffer.writeUInt16BE(0x0001, 0);
    requestBuffer.writeUInt16BE(0, 2);
    requestBuffer.writeUInt32BE(MAGIC_COOKIE, 4);
    transactionId.copy(requestBuffer, 8);

    const { host, port } = parseServer(server);
    const socket = createSocket(host.includes(':') ? 'udp6' : 'udp4');
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('STUN 请求超时'));
    }, timeoutMs);

    socket.on('message', (message) => {
      const address = parseStunResponse(message, transactionId);
      if (!address) {
        return;
      }
      clearTimeout(timer);
      socket.close();
      resolve(address);
    });
    socket.on('error', (error) => {
      clearTimeout(timer);
      socket.close();
      reject(error);
    });
    socket.send(requestBuffer, port, host, (error) => {
      if (error) {
        clearTimeout(timer);
        socket.close();
        reject(error);
      }
    });
  });

/**
 * 依次请求 STUN 服务获取外网地址
 * @param servers STUN 服务列表
 * @param timeoutMs 单个服务超时时间
 * @returns 外网地址
 */
export const getExternalAddress = async (
  servers = DEFAULT_STUN_SERVERS,
  timeoutMs = 5000,
): Promise<StunProbeResult> => {
  let lastError = new Error('没有可用的 STUN 服务');

  /** 依次尝试服务列表 */
  const tryServer = async (index: number): Promise<StunProbeResult> => {
    if (index >= servers.length) {
      throw lastError;
    }
    const server = servers[index];
    const startedAt = Date.now();
    try {
      const address = await queryStunServer(server, timeoutMs);
      return {
        ...address,
        server,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (error) {
      lastError = error as Error;
      return tryServer(index + 1);
    }
  };

  return tryServer(0);
};

/**
 * 并发请求多个 STUN 服务
 * 用于 NAT 类型分类：多个服务返回相同映射可提高锥形判断置信度
 * @param servers STUN 服务列表
 * @param timeoutMs 单个服务超时时间
 * @returns 成功样本与失败明细
 */
export const probeStunServers = async (
  servers = DEFAULT_STUN_SERVERS,
  timeoutMs = 5000,
): Promise<StunProbeCollection> => {
  const startedAt = Date.now();
  const targets = servers.length > 0 ? servers : DEFAULT_STUN_SERVERS;
  const settled = await Promise.allSettled(
    targets.map(async (server) => {
      const serverStartedAt = Date.now();
      const address = await queryStunServer(server, timeoutMs);
      return {
        ...address,
        server,
        elapsedMs: Date.now() - serverStartedAt,
      } satisfies StunProbeResult;
    }),
  );

  const samples: StunProbeResult[] = [];
  const failures: StunProbeFailure[] = [];
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      samples.push(result.value);
    } else {
      failures.push({
        server: targets[index],
        error: (result.reason as Error)?.message ?? 'STUN 请求失败',
      });
    }
  });

  return { samples, failures, elapsedMs: Date.now() - startedAt };
};
