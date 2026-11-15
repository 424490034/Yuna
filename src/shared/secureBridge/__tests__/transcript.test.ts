import { bytesToHex } from '@noble/hashes/utils.js';
import {
  buildAad,
  buildAId,
  buildBId,
  buildTT,
  confirmationMacs,
  keySchedule,
  pairTrafficKeys,
} from '../transcript';

/** 固定 32 字节测试块 */
function block(seed: number): Uint8Array {
  return new Uint8Array(32).fill(seed);
}

describe('身份与 AAD 构造', () => {
  it('身份串确定性且绑定各字段', () => {
    const input = {
      browser: 'chrome',
      verifiedOrigin: 'chrome-extension://abcdefghijklmnop',
      extensionId: 'abcdefghijklmnop',
      clientInstallationId: 'install-1',
    };
    const aId = buildAId(input);
    expect(bytesToHex(buildAId(input))).toBe(bytesToHex(aId));
    expect(
      bytesToHex(buildAId({ ...input, clientInstallationId: 'install-2' })),
    ).not.toBe(bytesToHex(aId));
    const bId = buildBId('instance-1');
    expect(bytesToHex(buildBId('instance-1'))).toBe(bytesToHex(bId));
    expect(bytesToHex(buildBId('instance-2'))).not.toBe(bytesToHex(bId));
  });

  it('缺失 AAD 字段与空字节编码一致', () => {
    const withNull = buildAad({
      protocolVersion: 1,
      pairNonce: 'nonce',
      bindingKey: null,
      digest: null,
    });
    const withEmpty = buildAad({
      protocolVersion: 1,
      pairNonce: 'nonce',
      bindingKey: new Uint8Array(0),
      digest: new Uint8Array(0),
    });
    expect(bytesToHex(withNull)).toBe(bytesToHex(withEmpty));
  });

  it('AAD 绑定协议版本与随机串', () => {
    const base = buildAad({
      protocolVersion: 1,
      pairNonce: 'nonce',
      bindingKey: null,
      digest: null,
    });
    expect(
      bytesToHex(
        buildAad({
          protocolVersion: 2,
          pairNonce: 'nonce',
          bindingKey: null,
          digest: null,
        }),
      ),
    ).not.toBe(bytesToHex(base));
    expect(
      bytesToHex(
        buildAad({
          protocolVersion: 1,
          pairNonce: 'other',
          bindingKey: null,
          digest: null,
        }),
      ),
    ).not.toBe(bytesToHex(base));
  });
});

describe('转录哈希与确认密钥', () => {
  const aId = buildAId({
    browser: 'chrome',
    verifiedOrigin: 'chrome-extension://abcdefghijklmnop',
    extensionId: 'abcdefghijklmnop',
    clientInstallationId: 'install-1',
  });
  const bId = buildBId('instance-1');
  const tt = buildTT({
    aId,
    bId,
    pA: block(1),
    pB: block(2),
    sharedSecret: block(3),
    w: 0x1234n,
  });
  const aad = buildAad({
    protocolVersion: 1,
    pairNonce: 'nonce',
    bindingKey: null,
    digest: null,
  });

  it('TT 确定性且受任一分量影响', () => {
    const rebuilt = buildTT({
      aId,
      bId,
      pA: block(1),
      pB: block(2),
      sharedSecret: block(3),
      w: 0x1234n,
    });
    expect(bytesToHex(tt)).toBe(bytesToHex(rebuilt));
    const changed = buildTT({
      aId,
      bId,
      pA: block(9),
      pB: block(2),
      sharedSecret: block(3),
      w: 0x1234n,
    });
    expect(bytesToHex(changed)).not.toBe(bytesToHex(tt));
  });

  it('派生 16 字节 Ke/确认键与 16 字节 Ka', () => {
    const keys = keySchedule(tt, aad);
    expect(keys.Ke).toHaveLength(16);
    expect(keys.Ka).toHaveLength(16);
    expect(keys.KcA).toHaveLength(16);
    expect(keys.KcB).toHaveLength(16);
    expect(bytesToHex(keys.KcA)).not.toBe(bytesToHex(keys.KcB));
    expect(bytesToHex(keySchedule(tt, aad).Ke)).toBe(bytesToHex(keys.Ke));
  });

  it('AAD 变化只影响确认键，不影响 Ke', () => {
    const otherAad = buildAad({
      protocolVersion: 1,
      pairNonce: 'nonce-2',
      bindingKey: null,
      digest: null,
    });
    const base = keySchedule(tt, aad);
    const changed = keySchedule(tt, otherAad);
    expect(bytesToHex(changed.Ke)).toBe(bytesToHex(base.Ke));
    expect(bytesToHex(changed.KcA)).not.toBe(bytesToHex(base.KcA));
  });

  it('确认 MAC 在 TT 被篡改后不一致', () => {
    const keys = keySchedule(tt, aad);
    const honest = confirmationMacs(keys.KcA, keys.KcB, tt);
    const tamperedTT = tt.slice();
    tamperedTT[tamperedTT.length - 1] ^= 1;
    const tampered = confirmationMacs(keys.KcA, keys.KcB, tamperedTT);
    expect(bytesToHex(honest.cA)).not.toBe(bytesToHex(tampered.cA));
    expect(bytesToHex(honest.cB)).not.toBe(bytesToHex(tampered.cB));
    expect(honest.cA).toHaveLength(32);
    expect(honest.cB).toHaveLength(32);
  });

  it('配对流量密钥双向分离', () => {
    const keys = keySchedule(tt, aad);
    const traffic = pairTrafficKeys(keys.Ke);
    expect(traffic.kC2S).toHaveLength(32);
    expect(traffic.kS2C).toHaveLength(32);
    expect(bytesToHex(traffic.kC2S)).not.toBe(bytesToHex(traffic.kS2C));
  });
});
