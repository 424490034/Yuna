/**
 * 协作协议版本协商纯核：v1/v3 能力集、降级、未知版本拒绝与序列化往返。
 */
import {
  COLLAB_PROTOCOL_VERSION_V1,
  COLLAB_PROTOCOL_VERSION_V3,
  capabilitiesForVersion,
  isCapabilityEnabled,
  negotiateCollabProtocol,
  normalizeCapabilityList,
  parseOptionalProtocolDescriptor,
  parseProtocolDescriptor,
  serializeProtocolDescriptor,
} from '../protocolVersionCore';

/** 判断能力数组是否包含指定能力 */
function has(capabilities: readonly string[], capability: string): boolean {
  return capabilities.includes(capability);
}

describe('collab protocol version negotiation', () => {
  it('v1 与 v1 协商为基线版本且不降级', () => {
    const result = negotiateCollabProtocol({
      localVersion: COLLAB_PROTOCOL_VERSION_V1,
      peerVersion: COLLAB_PROTOCOL_VERSION_V1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.version).toBe(COLLAB_PROTOCOL_VERSION_V1);
    expect(result.value.downgraded).toBe(false);
    expect(result.value.capabilities).toEqual(capabilitiesForVersion(COLLAB_PROTOCOL_VERSION_V1));
    expect(has(result.value.capabilities, 'snapshot-chunk')).toBe(true);
    expect(has(result.value.capabilities, 'resume')).toBe(true);
    expect(has(result.value.capabilities, 'deliverQueue')).toBe(true);
    expect(has(result.value.capabilities, 'writeToken')).toBe(false);
    expect(has(result.value.capabilities, 'followUp')).toBe(false);
  });

  it('v3 与 v3 协商为 v3 并启用 v3 专属能力', () => {
    const result = negotiateCollabProtocol({
      localVersion: COLLAB_PROTOCOL_VERSION_V3,
      peerVersion: COLLAB_PROTOCOL_VERSION_V3,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.version).toBe(COLLAB_PROTOCOL_VERSION_V3);
    expect(result.value.downgraded).toBe(false);
    expect(has(result.value.capabilities, 'writeToken')).toBe(true);
    expect(has(result.value.capabilities, 'followUp')).toBe(true);
    expect(isCapabilityEnabled(result.value, 'writeToken')).toBe(true);
  });

  it('v1 与 v3 协商降级到 v1，且不把 v3 能力下放', () => {
    const result = negotiateCollabProtocol({
      localVersion: COLLAB_PROTOCOL_VERSION_V3,
      peerVersion: COLLAB_PROTOCOL_VERSION_V1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.version).toBe(COLLAB_PROTOCOL_VERSION_V1);
    expect(result.value.downgraded).toBe(true);
    expect(result.value.capabilities).toEqual(capabilitiesForVersion(COLLAB_PROTOCOL_VERSION_V1));
    expect(has(result.value.capabilities, 'writeToken')).toBe(false);
    expect(has(result.value.capabilities, 'followUp')).toBe(false);
  });

  it('未知版本一律拒绝', () => {
    const peer = negotiateCollabProtocol({ localVersion: COLLAB_PROTOCOL_VERSION_V3, peerVersion: 2 });
    expect(peer.ok).toBe(false);
    if (!peer.ok) {
      expect(peer.code).toBe('unsupported-version');
    }
    const local = negotiateCollabProtocol({ localVersion: 99, peerVersion: COLLAB_PROTOCOL_VERSION_V3 });
    expect(local.ok).toBe(false);
    if (!local.ok) {
      expect(local.code).toBe('unsupported-version');
    }
  });

  it('能力裁剪到双方共同且版本支持的交集', () => {
    const result = negotiateCollabProtocol({
      localVersion: COLLAB_PROTOCOL_VERSION_V3,
      peerVersion: COLLAB_PROTOCOL_VERSION_V1,
      localCapabilities: ['snapshot-chunk', 'writeToken', 'unknown-cap'],
      peerCapabilities: ['snapshot-chunk', 'resume', 'writeToken'],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.version).toBe(COLLAB_PROTOCOL_VERSION_V1);
    expect(result.value.capabilities).toEqual(['snapshot-chunk']);
  });

  it('能力列表拒绝非数组与非字符串条目，忽略未知能力', () => {
    expect(normalizeCapabilityList('nope', COLLAB_PROTOCOL_VERSION_V3).ok).toBe(false);
    expect(normalizeCapabilityList([1], COLLAB_PROTOCOL_VERSION_V3).ok).toBe(false);
    const trimmed = normalizeCapabilityList(['resume', 'ghost'], COLLAB_PROTOCOL_VERSION_V3);
    expect(trimmed.ok).toBe(true);
    if (trimmed.ok) {
      expect(trimmed.value).toEqual(['resume']);
    }
  });

  it('协议描述序列化往返后保持一致且不含任何密钥字段', () => {
    const descriptor = {
      protocolVersion: COLLAB_PROTOCOL_VERSION_V3,
      capabilities: capabilitiesForVersion(COLLAB_PROTOCOL_VERSION_V3),
    };
    const serialized = serializeProtocolDescriptor(descriptor);
    expect(Object.keys(serialized).sort()).toEqual(['capabilities', 'protocolVersion']);
    const roundtrip = parseProtocolDescriptor(serialized);
    expect(roundtrip.ok).toBe(true);
    if (roundtrip.ok) {
      expect(roundtrip.value).toEqual(descriptor);
    }
    const text = JSON.stringify(serialized);
    expect(text).not.toContain('passphrase');
    expect(text).not.toContain('token');
    expect(text).not.toContain('key');
  });

  it('缺省协议描述按 v1 兼容旧对端，完全缺省时可选解析为 undefined', () => {
    const optional = parseOptionalProtocolDescriptor({ type: 'peer-joined', senderId: 'g1' });
    expect(optional.ok).toBe(true);
    if (optional.ok) {
      expect(optional.value).toBeUndefined();
    }
    const legacy = parseProtocolDescriptor({ type: 'peer-joined' });
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.value.protocolVersion).toBe(COLLAB_PROTOCOL_VERSION_V1);
    }
  });
});
