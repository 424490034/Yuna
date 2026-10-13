/**
 * @jest-environment node
 */
// info deterministicIdCore 单元测试：同种子稳定、UUID 形状、异种子相异
import { deterministicUuid, isDeterministicUuid } from '../deterministicIdCore';

describe('deterministicUuid', () => {
  it('相同种子派生相同 id（确定性）', () => {
    expect(deterministicUuid('conversation:42')).toBe(deterministicUuid('conversation:42'));
  });

  it('不同种子派生不同 id', () => {
    expect(deterministicUuid('a')).not.toBe(deterministicUuid('b'));
  });

  it('输出为 8-4-4-4-12 十六进制 UUID 形状', () => {
    const id = deterministicUuid('seed');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(isDeterministicUuid(id)).toBe(true);
  });

  it('非 UUID 形状被 isDeterministicUuid 拒绝', () => {
    expect(isDeterministicUuid('not-a-uuid')).toBe(false);
  });
});
