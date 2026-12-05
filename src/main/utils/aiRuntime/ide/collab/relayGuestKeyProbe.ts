/**
 * relay guest 密钥探针：以 guest 身份短连 relay，等待 host 密封帧后派生房间密钥。
 * 探针只读取密钥材料，不发送业务帧，不写日志，不把口令或密钥回传渲染层。
 */
import { randomBytes } from 'node:crypto';
import {
  CollabRelayClient,
  normalizeRelayConfig,
  type RelaySocketFactory,
} from './relayClientCore';
import {
  GuestKeyProbeError,
  type GuestKeyMaterial,
  type GuestKeyPreloadInput,
  type GuestKeyProbe,
} from './guestKeyPreloadCore';

/** 探针依赖 */
export interface RelayGuestKeyProbeOptions {
  /** 注入 socket 工厂（测试用） */
  socketFactory?: RelaySocketFactory;
}

/** 构造立即失败的探针 */
function rejectedProbe(error: Error): GuestKeyProbe {
  return {
    promise: Promise.reject(error),
    cancel: () => undefined,
  };
}

/** 创建 relay guest 密钥探针 */
export function createRelayGuestKeyProbe(
  input: GuestKeyPreloadInput,
  options?: RelayGuestKeyProbeOptions,
): GuestKeyProbe {
  const passphrase = input.passphrase.trim();
  if (!passphrase) {
    return rejectedProbe(new GuestKeyProbeError('invalid-passphrase', '缺少房间口令，无法预取密钥'));
  }
  const parsed = normalizeRelayConfig({ url: input.relayUrl, token: input.relayToken });
  if (!parsed.ok) {
    return rejectedProbe(new GuestKeyProbeError('relay-invalid', parsed.message));
  }
  if (!parsed.value) {
    return rejectedProbe(new GuestKeyProbeError('relay-invalid', '缺少 relay 地址'));
  }
  const client = new CollabRelayClient(parsed.value, options?.socketFactory);
  const senderId = `pk-${randomBytes(9).toString('base64url')}`;
  let settled = false;
  let resolveProbe: (material: GuestKeyMaterial) => void = () => undefined;
  let rejectProbe: (error: Error) => void = () => undefined;
  const promise = new Promise<GuestKeyMaterial>((resolve, reject) => {
    resolveProbe = resolve;
    rejectProbe = reject;
  });
  const settle = (action: () => void): void => {
    if (settled) {
      return;
    }
    settled = true;
    client.close();
    action();
  };
  client.setBinding({
    roomId: input.roomId,
    senderId,
    role: 'guest',
    passphrase,
  });
  client.setEvents({
    onFrame: () => {
      const material = client.resolvedKeyMaterial();
      if (!material) {
        return;
      }
      settle(() => resolveProbe(material));
    },
    onError: (code, message) => {
      if (code === 'invalid-passphrase') {
        settle(() => rejectProbe(new GuestKeyProbeError('invalid-passphrase', message)));
      }
    },
    onStatus: status => {
      if (status === 'unsupported') {
        settle(() =>
          rejectProbe(new GuestKeyProbeError('relay-unreachable', '当前环境不支持 relay WebSocket')),
        );
      }
    },
  });
  client.connect();
  return {
    promise,
    cancel: () => {
      settle(() => rejectProbe(new GuestKeyProbeError('unavailable', '已取消预取协作密钥')));
    },
  };
}
