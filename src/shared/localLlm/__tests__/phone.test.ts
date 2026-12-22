/**
 * 手机共享契约测试：配对链接与通道集合。
 */
import {
  pairingUrl,
  PHONE_DEFAULT_PORT,
  PHONE_EVENTS,
  PHONE_INVOKE_CHANNELS,
  PHONE_LINK_SCHEME,
  PHONE_PROTOCOL,
} from '../phone';

describe('phone shared', () => {
  it('常量与配对链接拼接', () => {
    expect(PHONE_PROTOCOL).toBe(1);
    expect(PHONE_DEFAULT_PORT).toBe(7421);
    expect(PHONE_INVOKE_CHANNELS).toContain('models:list');
    expect(PHONE_INVOKE_CHANNELS).toContain('writing:save-scene');
    expect(PHONE_INVOKE_CHANNELS).toContain('prompts:save');
    expect([...PHONE_EVENTS].sort()).toEqual(['adventure:job', 'dataset:item', 'writing:job']);
    expect(pairingUrl('100.64.0.1', 7421, 'tok en/+=')).toBe(
      `${PHONE_LINK_SCHEME}://pair?host=100.64.0.1&port=7421&token=tok%20en%2F%2B%3D`,
    );
  });
});
