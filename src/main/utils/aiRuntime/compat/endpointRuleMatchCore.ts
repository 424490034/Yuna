/**
 * endpointRuleMatchCore — 端点指纹规则的匹配与证据描述（纯函数，无 IO）
 */
import {
  DETECT_RULE_EVIDENCE_PROPS,
  type EndpointDetectRule,
} from './servingEngineDetectionRules';
import type {
  EndpointObservation,
  EndpointObservations,
} from './endpointDetectionTypes';

/** 是否为普通对象记录 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 是否自有属性 */
function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/** 解析 JSON 正文；非 JSON 返回 undefined */
export function parseJson(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

/** `/models` 为成功且非空的对象数组时返回其条目，否则 undefined */
export function modelEntries(
  observation: EndpointObservation | undefined,
): readonly Record<string, unknown>[] | undefined {
  if (!observation || observation.status < 200 || observation.status >= 300) {
    return undefined;
  }
  const payload = parseJson(observation.body);
  if (!isRecord(payload) || !Array.isArray(payload.data) || payload.data.length === 0) {
    return undefined;
  }
  return payload.data.every(isRecord) ? payload.data : undefined;
}

/** 按点分路径取 JSON 值（支持数组下标） */
function jsonAt(value: unknown, dottedPath: string): unknown {
  let current = value;
  for (const segment of dottedPath.split('.')) {
    if (Array.isArray(current) && /^\d+$/.test(segment)) {
      current = current[Number(segment)];
    } else if (isRecord(current) && hasOwn(current, segment)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

/** 规则强度：服务身份（头/独有路由）> 卡片 owner 字面量 > 卡片形态 */
export function ruleStrength(rule: EndpointDetectRule): number {
  if (rule.get !== undefined || rule.server !== undefined || rule.headerPrefix !== undefined) {
    return 3;
  }
  return rule.ownedBy !== undefined ? 2 : 1;
}

/** `/models` 单条卡片是否满足规则 */
function entryMatches(rule: EndpointDetectRule, entry: Record<string, unknown>): boolean {
  if (rule.ownedBy !== undefined && entry.owned_by !== rule.ownedBy) {
    return false;
  }
  if (rule.entryKeys) {
    let count = 0;
    for (const key in entry) {
      if (!rule.entryKeys.includes(key)) {
        return false;
      }
      count++;
    }
    if (count !== rule.entryKeys.length) {
      return false;
    }
  }
  return !rule.entryHas || rule.entryHas.every((key) => hasOwn(entry, key));
}

/** 响应头是否存在指定前缀的名称 */
function hasHeaderPrefix(response: EndpointObservation, prefix: string): boolean {
  for (const name in response.headers) {
    if (name.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

/** root 路由正文字段是否满足规则 */
function bodyMatches(
  observation: EndpointObservation | undefined,
  rule: EndpointDetectRule,
  jsonCache: Map<string, unknown>,
  path: string,
): boolean {
  if (!observation || observation.status < 200 || observation.status >= 300) {
    return false;
  }
  if (rule.textPrefix !== undefined) {
    return observation.body.startsWith(rule.textPrefix);
  }
  let json = jsonCache.get(path);
  if (!jsonCache.has(path)) {
    json = parseJson(observation.body);
    jsonCache.set(path, json);
  }
  if (typeof json !== 'object' || json === null) {
    return false;
  }
  if (rule.jsonKey === undefined) {
    return true;
  }
  const value = jsonAt(json, rule.jsonKey);
  return rule.jsonEquals === undefined ? value !== undefined : value === rule.jsonEquals;
}

/** 单条规则是否命中观测集合 */
export function ruleMatches(
  rule: EndpointDetectRule,
  observations: EndpointObservations,
  entries: readonly Record<string, unknown>[] | undefined,
  responses: readonly EndpointObservation[],
  jsonCache: Map<string, unknown>,
): boolean {
  if (rule.ownedBy !== undefined || rule.entryKeys || rule.entryHas) {
    if (!entries || !entries.every((entry) => entryMatches(rule, entry))) {
      return false;
    }
  }
  if (
    rule.server !== undefined &&
    !responses.some((response) => response.headers.server?.startsWith(rule.server as string))
  ) {
    return false;
  }
  if (
    rule.headerPrefix !== undefined &&
    !responses.some((response) => hasHeaderPrefix(response, rule.headerPrefix as string))
  ) {
    return false;
  }
  return rule.get === undefined
    ? true
    : bodyMatches(observations.root[rule.get], rule, jsonCache, rule.get);
}

/** 把规则描述成 KDL 属性形式的证据串 */
export function describeRule(rule: EndpointDetectRule): string {
  const props: string[] = [];
  for (const [field, prop] of DETECT_RULE_EVIDENCE_PROPS) {
    const value = rule[field];
    if (value !== undefined) {
      const text = Array.isArray(value) ? value.join(' ') : String(value);
      props.push(`${prop}=${JSON.stringify(text)}`);
    }
  }
  return props.join(' ');
}
