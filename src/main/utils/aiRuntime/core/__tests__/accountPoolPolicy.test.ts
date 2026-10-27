/**
 * 轮转池策略单测（白名单解析、白名单过滤、key 脱敏）
 *
 * @jest-environment node
 */

import {
  filterRotationAccountsByAllowlist,
  parseRotationKeyAllowlist,
} from '../accountPoolPolicy';

describe('accountPoolPolicy', () => {
  describe('parseRotationKeyAllowlist', () => {
    it('未声明时返回空结论（零变化）', () => {
      expect(parseRotationKeyAllowlist(undefined)).toEqual({});
      expect(parseRotationKeyAllowlist({})).toEqual({});
      expect(
        parseRotationKeyAllowlist({ rotationKeyAllowlist: undefined }),
      ).toEqual({});
    });

    it('合法账户 id 数组解析为白名单集合', () => {
      const resolution = parseRotationKeyAllowlist({
        rotationKeyAllowlist: ['acc-1', 'acc-2'],
      });
      expect(resolution.allowlist).toEqual(new Set(['acc-1', 'acc-2']));
      expect(resolution.invalidReason).toBeUndefined();
    });

    it('非数组配置给出诊断并视为未声明', () => {
      const resolution = parseRotationKeyAllowlist({
        rotationKeyAllowlist: 'acc-1',
      });
      expect(resolution.allowlist).toBeUndefined();
      expect(resolution.invalidReason).toBeTruthy();
    });

    it('含非字符串元素给出诊断并视为未声明', () => {
      const resolution = parseRotationKeyAllowlist({
        rotationKeyAllowlist: ['acc-1', 123],
      });
      expect(resolution.allowlist).toBeUndefined();
      expect(resolution.invalidReason).toBeTruthy();
    });

    it('含空串元素给出诊断并视为未声明', () => {
      const resolution = parseRotationKeyAllowlist({
        rotationKeyAllowlist: ['acc-1', ''],
      });
      expect(resolution.allowlist).toBeUndefined();
      expect(resolution.invalidReason).toBeTruthy();
    });

    it('含前后空白元素给出诊断并视为未声明', () => {
      const resolution = parseRotationKeyAllowlist({
        rotationKeyAllowlist: [' acc-1'],
      });
      expect(resolution.allowlist).toBeUndefined();
      expect(resolution.invalidReason).toBeTruthy();
    });

    it('空数组视为声明了空白名单（拒绝全部池外账户）', () => {
      const resolution = parseRotationKeyAllowlist({
        rotationKeyAllowlist: [],
      });
      expect(resolution.allowlist).toEqual(new Set());
      expect(resolution.invalidReason).toBeUndefined();
    });
  });

  describe('filterRotationAccountsByAllowlist', () => {
    const accounts = [
      { id: 'acc-1' },
      { id: 'acc-2' },
      { id: 'acc-3' },
    ];

    it('未声明白名单时全部保留（零变化）', () => {
      const result = filterRotationAccountsByAllowlist(accounts, undefined);
      expect(result.kept.map((a) => a.id)).toEqual(['acc-1', 'acc-2', 'acc-3']);
      expect(result.excluded).toHaveLength(0);
    });

    it('声明白名单时仅白名单内账户保留', () => {
      const result = filterRotationAccountsByAllowlist(
        accounts,
        new Set(['acc-1', 'acc-3']),
      );
      expect(result.kept.map((a) => a.id)).toEqual(['acc-1', 'acc-3']);
      expect(result.excluded.map((a) => a.id)).toEqual(['acc-2']);
    });

    it('全部被排除时 kept 为空', () => {
      const result = filterRotationAccountsByAllowlist(
        accounts,
        new Set(['acc-x']),
      );
      expect(result.kept).toHaveLength(0);
      expect(result.excluded.map((a) => a.id)).toEqual(['acc-1', 'acc-2', 'acc-3']);
    });

    it('不改变输入数组', () => {
      const input = [...accounts];
      filterRotationAccountsByAllowlist(input, new Set(['acc-1']));
      expect(input).toHaveLength(3);
    });
  });
});
