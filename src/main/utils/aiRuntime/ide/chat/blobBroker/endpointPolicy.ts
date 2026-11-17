/**
 * blobBroker/endpointPolicy — 自托管上传端点的地址策略。
 *
 * 职责：解析端点 URL 并校验目标地址：https 仅允许公网地址，
 * http 仅允许本机环回；拒绝私网、链路本地、未指定与 IPv6 映射私网。
 */

/** 端点校验结论 */
export type SelfHostedEndpointResult =
	| { ok: true; url: string; addresses?: readonly string[] }
	| { ok: false; reason: string };

/** 去除 IPv6 方括号 */
function stripIpv6Brackets(host: string): string {
	if (host.startsWith('[') && host.endsWith(']')) {
		return host.slice(1, -1);
	}
	return host;
}

/** 解析点分十进制 IPv4（非法返回 null） */
function parseIpv4(host: string): number[] | null {
	const parts = host.split('.');
	if (parts.length !== 4) {
		return null;
	}
	const bytes: number[] = [];
	for (const part of parts) {
		if (!/^\d{1,3}$/.test(part)) {
			return null;
		}
		const value = Number(part);
		if (value > 255) {
			return null;
		}
		bytes.push(value);
	}
	return bytes;
}

/** 解析 IPv6 文本为 16 字节（非法返回 null，支持 :: 压缩与内嵌 IPv4） */
function parseIpv6(host: string): number[] | null {
	const text = stripIpv6Brackets(host).toLowerCase();
	if (!text.includes(':') || !/^[0-9a-f:.]+$/.test(text)) {
		return null;
	}
	const doubleIndex = text.indexOf('::');
	if (doubleIndex !== -1 && text.indexOf('::', doubleIndex + 1) !== -1) {
		return null;
	}
	const left = doubleIndex === -1 ? text : text.slice(0, doubleIndex);
	const right = doubleIndex === -1 ? '' : text.slice(doubleIndex + 2);
	/** 解析冒号分隔的组片段 */
	const readGroups = (segment: string): number[] | null => {
		if (!segment) {
			return [];
		}
		const parts = segment.split(':');
		const bytes: number[] = [];
		for (let index = 0; index < parts.length; index += 1) {
			const part = parts[index];
			if (!part) {
				return null;
			}
			if (part.includes('.')) {
				if (index !== parts.length - 1) {
					return null;
				}
				const v4 = parseIpv4(part);
				if (!v4) {
					return null;
				}
				bytes.push(...v4);
				continue;
			}
			if (!/^[0-9a-f]{1,4}$/.test(part)) {
				return null;
			}
			const value = parseInt(part, 16);
			bytes.push((value >> 8) & 0xff, value & 0xff);
		}
		return bytes;
	};
	const leftBytes = readGroups(left);
	const rightBytes = readGroups(right);
	if (!leftBytes || !rightBytes) {
		return null;
	}
	if (doubleIndex === -1) {
		return leftBytes.length === 16 ? leftBytes : null;
	}
	const missing = 16 - leftBytes.length - rightBytes.length;
	if (missing < 1) {
		return null;
	}
	return [...leftBytes, ...new Array<number>(missing).fill(0), ...rightBytes];
}

/** 判断字节数组是否全零 */
function isAllZero(bytes: number[]): boolean {
	return bytes.every((value) => value === 0);
}

/** 判断 IPv4 是否环回（127/8） */
function isIpv4Loopback(bytes: number[]): boolean {
	return bytes[0] === 127;
}

/** 判断 IPv4 是否私网/保留/链路本地等非公网地址 */
function isIpv4NonPublic(bytes: number[]): boolean {
	const [a, b, c] = bytes;
	return (
		a === 0 ||
		a === 10 ||
		(a === 100 && b >= 64 && b <= 127) ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 0 && c === 0) ||
		(a === 192 && b === 0 && c === 2) ||
		(a === 192 && b === 168) ||
		(a === 198 && (b === 18 || b === 19)) ||
		(a === 198 && b === 51 && c === 100) ||
		(a === 203 && b === 0 && c === 113) ||
		a >= 224
	);
}

/** 判断 IPv6 是否环回（::1） */
function isIpv6Loopback(bytes: number[]): boolean {
	return isAllZero(bytes.slice(0, 15)) && bytes[15] === 1;
}

/** 判断 IPv6 是否链路本地（fe80::/10） */
function isIpv6LinkLocal(bytes: number[]): boolean {
	return bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80;
}

/** 判断 IPv6 是否唯一本地（fc00::/7） */
function isIpv6UniqueLocal(bytes: number[]): boolean {
	return (bytes[0] & 0xfe) === 0xfc;
}

/** 判断 IPv6 是否组播（ff00::/8） */
function isIpv6Multicast(bytes: number[]): boolean {
	return bytes[0] === 0xff;
}

/** 判断 IPv6 是否文档地址（2001:db8::/32） */
function isIpv6Documentation(bytes: number[]): boolean {
	return bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8;
}

/** 提取 IPv6 内嵌 IPv4（IPv4 映射/兼容地址；:: 与 ::1 除外） */
function embeddedIpv4(bytes: number[]): number[] | null {
	const mapped =
		isAllZero(bytes.slice(0, 10)) && bytes[10] === 0xff && bytes[11] === 0xff;
	const last4 = bytes.slice(12);
	// info :: 与 ::1 是未指定/环回地址，不按 IPv4 兼容地址归一
	const compatible =
		isAllZero(bytes.slice(0, 12)) &&
		!isAllZero(last4) &&
		!(isAllZero(last4.slice(0, 3)) && last4[3] === 1);
	if (mapped || compatible) {
		return last4;
	}
	return null;
}

/**
 * 校验端点协议与主机地址（返回拒绝原因；null 表示通过）。
 * 供字面量校验与 DNS 解析后的逐地址复核共用。
 * @param protocol URL 协议（http:/https:）
 * @param hostname 主机名或 IP 字面量
 * @returns 拒绝原因；通过返回 null
 */
export function checkEndpointHostValue(protocol: string, hostname: string): string | null {
	const host = hostname.toLowerCase();
	const bare = stripIpv6Brackets(host).replace(/\.$/, '');
	const ipv4 = parseIpv4(bare);
	const ipv6 = ipv4 ? null : parseIpv6(bare);
	const embedded = ipv6 ? embeddedIpv4(ipv6) : null;
	const effectiveV4 = ipv4 ?? embedded;
	const effectiveV6 = embedded ? null : ipv6;
	const loopback = effectiveV4
		? isIpv4Loopback(effectiveV4)
		: effectiveV6
			? isIpv6Loopback(effectiveV6)
			: bare === 'localhost';
	// info http 仅允许本机环回，https 仅允许公网地址
	if (protocol === 'http:') {
		return loopback ? null : 'insecure-http';
	}
	if (loopback) {
		return 'loopback-https';
	}
	if (!effectiveV4 && !effectiveV6) {
		return null;
	}
	if (effectiveV4) {
		if (isAllZero(effectiveV4)) {
			return 'unspecified-address';
		}
		return isIpv4NonPublic(effectiveV4) ? 'private-address' : null;
	}
	const bytes = effectiveV6 as number[];
	if (isAllZero(bytes)) {
		return 'unspecified-address';
	}
	if (isIpv6LinkLocal(bytes)) {
		return 'link-local-address';
	}
	if (isIpv6UniqueLocal(bytes)) {
		return 'private-address';
	}
	if (isIpv6Multicast(bytes) || isIpv6Documentation(bytes)) {
		return 'non-public-address';
	}
	return null;
}

/** 校验 URL 端点主机（字面量阶段；DNS 解析后用 checkEndpointHostValue 逐地址复核） */
function checkEndpointHost(url: URL): string | null {
	return checkEndpointHostValue(url.protocol, url.hostname);
}

/** 归一化并校验自托管端点（未配置与非法分别返回原因） */
export function resolveSelfHostedEndpoint(endpoint: string): SelfHostedEndpointResult {
	const trimmed = endpoint.trim();
	if (!trimmed) {
		return { ok: false, reason: 'not-configured' };
	}
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return { ok: false, reason: 'invalid-url' };
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		return { ok: false, reason: 'invalid-protocol' };
	}
	if (url.username || url.password) {
		return { ok: false, reason: 'credentials-in-url' };
	}
	const hostReason = checkEndpointHost(url);
	if (hostReason) {
		return { ok: false, reason: hostReason };
	}
	return { ok: true, url: url.toString() };
}
