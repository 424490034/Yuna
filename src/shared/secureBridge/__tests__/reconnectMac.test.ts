import { bytesToHex } from '@noble/hashes/utils.js';
import {
  buildRT,
  reconnectMacClient,
  reconnectMacServer,
  reconnectTrafficKeys,
} from '../reconnectMac';

/** 构造固定重连记录 */
function transcript(instanceId = 'instance-1'): Uint8Array {
  return buildRT({
    protocolVersion: 1,
    credentialId: 'credential-1',
    browser: 'chrome',
    verifiedOrigin: 'chrome-extension://abcdefghijklmnop',
    instanceId,
  });
}

const mutualKey = new Uint8Array(32).fill(7);
const serverNonce = new Uint8Array([1, 2, 3, 4]);
const clientNonce = new Uint8Array([5, 6, 7, 8]);

describe('重连记录', () => {
  it('记录确定性且绑定实例标识', () => {
    expect(bytesToHex(transcript())).toBe(bytesToHex(transcript()));
    expect(bytesToHex(transcript('instance-2'))).not.toBe(
      bytesToHex(transcript()),
    );
  });
});

describe('重连 MAC', () => {
  const rt = transcript();
  const input = { mutualKey, serverNonce, clientNonce, transcript: rt };

  it('双方 MAC 确定性且方向分离', () => {
    const client = reconnectMacClient(input);
    const server = reconnectMacServer(input);
    expect(client).toHaveLength(32);
    expect(server).toHaveLength(32);
    expect(bytesToHex(client)).toBe(bytesToHex(reconnectMacClient(input)));
    expect(bytesToHex(client)).not.toBe(bytesToHex(server));
  });

  it('任一输入被篡改都会改变 MAC', () => {
    const client = bytesToHex(reconnectMacClient(input));
    expect(
      bytesToHex(
        reconnectMacClient({ ...input, serverNonce: new Uint8Array([9, 2, 3, 4]) }),
      ),
    ).not.toBe(client);
    expect(
      bytesToHex(reconnectMacClient({ ...input, transcript: transcript('other') })),
    ).not.toBe(client);
    expect(
      bytesToHex(
        reconnectMacClient({ ...input, mutualKey: new Uint8Array(32).fill(8) }),
      ),
    ).not.toBe(client);
  });
});

describe('重连流量密钥', () => {
  it('双向密钥分离且随随机串变化', () => {
    const first = reconnectTrafficKeys(mutualKey, serverNonce, clientNonce);
    const second = reconnectTrafficKeys(
      mutualKey,
      serverNonce,
      new Uint8Array([5, 6, 7, 9]),
    );
    expect(first.kC2S).toHaveLength(32);
    expect(bytesToHex(first.kC2S)).not.toBe(bytesToHex(first.kS2C));
    expect(bytesToHex(first.kC2S)).not.toBe(bytesToHex(second.kC2S));
  });
});
