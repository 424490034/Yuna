/**
 * key 隐私工具单测（池相关日志脱敏）
 *
 * @jest-environment node
 */

import { maskKeyTail } from '../keyPrivacy';

describe('keyPrivacy', () => {
  describe('maskKeyTail', () => {
    it('长 key 脱敏为尾 4 位', () => {
      expect(maskKeyTail('sk-abcdef123456')).toBe('****3456');
    });

    it('短 key 全掩码不泄漏', () => {
      expect(maskKeyTail('abc')).toBe('****');
      expect(maskKeyTail('abcd')).toBe('****');
    });

    it('空 key 返回空串', () => {
      expect(maskKeyTail('')).toBe('');
    });
  });
});
