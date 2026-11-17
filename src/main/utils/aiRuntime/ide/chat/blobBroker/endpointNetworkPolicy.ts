/**
 * blobBroker/endpointNetworkPolicy — 自托管端点的 DNS 解析后地址复核。
 *
 * 字面量阶段由 endpointPolicy 校验协议/网段；本模块在真正发起请求前解析域名，
 * 对每条解析记录复用同一网段策略，防止域名解析到私网/回环/链路本地地址。
 */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
	checkEndpointHostValue,
	resolveSelfHostedEndpoint,
	type SelfHostedEndpointResult,
} from './endpointPolicy';

/** DNS 解析器（逐主机返回全部记录；测试可注入） */
export type EndpointLookup = (hostname: string) => Promise<readonly { address: string }[]>;

/** 缺省 DNS 解析器 */
const defaultLookup: EndpointLookup = (hostname) => lookup(hostname, { all: true });

/** 解析并校验入参 */
export interface ResolveEndpointNetworkInput {
	/** 待校验端点 URL */
	endpoint: string;
	/** DNS 解析器覆盖（测试） */
	lookupFn?: EndpointLookup;
}

/** 去除 IPv6 方括号 */
function stripBrackets(hostname: string): string {
	return hostname.replace(/^\[|\]$/g, '');
}

/**
 * 解析域名并逐条校验解析地址。
 * @param input 端点与可选 DNS 解析器
 * @returns 通过时返回归一化 URL；否则返回拒绝原因
 */
export async function resolveSelfHostedEndpointForNetwork(
	input: ResolveEndpointNetworkInput,
): Promise<SelfHostedEndpointResult> {
	const literal = resolveSelfHostedEndpoint(input.endpoint);
	// info http 域名在字面量阶段会以 insecure-http 拒绝，仍允许 DNS 解析后仅回环的地址
	const allowHttpDomain = !literal.ok && literal.reason === 'insecure-http';
	if (!literal.ok && !allowHttpDomain) {
		return literal;
	}
	let url: URL;
	try {
		url = new URL(input.endpoint.trim());
	} catch {
		return literal;
	}
	const host = stripBrackets(url.hostname);
	// info IP 字面量在字面量阶段已完成网段校验，无需再解析
	if (isIP(host) !== 0) {
		return literal;
	}
	let records: readonly { address: string }[];
	try {
		records = await (input.lookupFn ?? defaultLookup)(host);
	} catch {
		return { ok: false, reason: 'dns-resolution-failed' };
	}
	if (records.length === 0) {
		return { ok: false, reason: 'dns-resolution-failed' };
	}
	// info http 仅允许解析结果全部为回环地址
	if (allowHttpDomain) {
		for (const record of records) {
			if (checkEndpointHostValue('http:', record.address) !== null) {
				return { ok: false, reason: 'insecure-http' };
			}
		}
		return { ok: true, url: url.toString(), addresses: records.map((record) => record.address) };
	}
	for (const record of records) {
		const reason = checkEndpointHostValue(url.protocol, record.address);
		if (reason) {
			return { ok: false, reason: `dns-${reason}` };
		}
	}
	return { ok: true, url: url.toString(), addresses: records.map((record) => record.address) };
}
