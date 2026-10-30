/**
 * attachmentRefTextCore 测试 — blob 引用协议（TDD，WS-AB AB2）。
 *
 * 覆盖：`blob://<sha256>` 引用生成/解析回环、非法引用拒绝、前缀判定。
 */
import {
	BLOB_HASH_RE,
	BLOB_REF_PREFIX,
	isBlobRef,
	makeBlobRef,
	parseBlobRef,
} from '../attachmentRefTextCore';

/** 测试用合法 64 位十六进制哈希 */
const HASH_A = 'a'.repeat(64);
/** 测试用另一合法哈希 */
const HASH_B = 'b1'.repeat(32);

describe('blob 引用协议（AB2）', () => {
	it('makeBlobRef 生成带前缀的引用', () => {
		expect(makeBlobRef(HASH_A)).toBe(`blob://${HASH_A}`);
	});

	it('生成 → 解析回环还原同一哈希', () => {
		const ref = makeBlobRef(HASH_B);
		expect(isBlobRef(ref)).toBe(true);
		expect(parseBlobRef(ref)).toBe(HASH_B);
	});

	it('非引用字符串 isBlobRef 返回 false', () => {
		expect(isBlobRef('data:image/png;base64,AAAA')).toBe(false);
		expect(isBlobRef('plain text')).toBe(false);
		expect(isBlobRef('')).toBe(false);
	});

	it('isBlobRef 仅判定前缀形态（合法性由 parseBlobRef 收口）', () => {
		expect(isBlobRef('blob://not-a-hash')).toBe(true);
		expect(parseBlobRef('blob://not-a-hash')).toBeNull();
	});

	it('解析非引用字符串返回 null', () => {
		expect(parseBlobRef('plain text')).toBeNull();
	});

	it('解析非法哈希后缀返回 null（路径逃逸防护唯一收口）', () => {
		expect(parseBlobRef('blob://../../etc/passwd')).toBeNull();
		expect(parseBlobRef(`blob://${'A'.repeat(64)}`)).toBeNull();
		expect(parseBlobRef(`blob://${'a'.repeat(63)}`)).toBeNull();
		expect(parseBlobRef(`blob://${'a'.repeat(65)}`)).toBeNull();
	});

	it('哈希形状正则只接受 64 位小写十六进制', () => {
		expect(BLOB_HASH_RE.test(HASH_A)).toBe(true);
		expect(BLOB_HASH_RE.test('ABCDEF')).toBe(false);
	});

	it('前缀常量与会话内引用写法一致', () => {
		expect(BLOB_REF_PREFIX).toBe('blob://');
	});
});
