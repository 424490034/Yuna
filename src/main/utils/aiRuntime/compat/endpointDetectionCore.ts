/**
 * endpointDetectionCore — 本地 serving-engine 端点指纹识别（纯函数，无 IO）
 *
 * 口径：
 * - 仅在“最强匹配层”唯一命中时得出结论，同层多类型或全部未命中视为未识别；
 * - 未命中仅在所有 GET 均拿到响应时结论，传输失败留待下次刷新重试。
 */
import { SERVING_ENGINE_DETECT_RULES } from './servingEngineDetectionRules';
import {
  describeRule,
  modelEntries,
  ruleMatches,
  ruleStrength,
} from './endpointRuleMatchCore';
import type {
  EndpointObservation,
  EndpointObservations,
  EndpointProbePlan,
  EndpointTypeMatch,
} from './endpointDetectionTypes';
import type { EndpointTypeDetection } from './endpointTypeCacheCore';

// info 探测 URL/计划生成在拆分子模块，此处保持对外统一入口
export { endpointRootUrl, endpointProbePlan } from './endpointPlanCore';
export type {
  EndpointFetch,
  EndpointFetchResponse,
  EndpointObservation,
  EndpointObservations,
  EndpointProbePlan,
  EndpointRootProbe,
  EndpointTypeMatch,
  ProbeEndpointTypeInput,
} from './endpointDetectionTypes';

/** 观测集合唯一指纹出的端点类型；仅最强匹配层计数，歧义或未命中返回 undefined */
export function detectEndpointType(
  observations: EndpointObservations,
): EndpointTypeMatch | undefined {
  const entries = modelEntries(observations.models);
  const responses: EndpointObservation[] = [];
  if (observations.models) {
    responses.push(observations.models);
  }
  for (const path in observations.root) {
    const observation = observations.root[path];
    if (observation) {
      responses.push(observation);
    }
  }
  const jsonCache = new Map<string, unknown>();
  let best = 0;
  let match: EndpointTypeMatch | undefined;
  let ambiguous = false;
  for (const type in SERVING_ENGINE_DETECT_RULES) {
    for (const rule of SERVING_ENGINE_DETECT_RULES[type] ?? []) {
      const strength = ruleStrength(rule);
      if (
        strength < best ||
        !ruleMatches(rule, observations, entries, responses, jsonCache)
      ) {
        continue;
      }
      if (strength > best) {
        best = strength;
        match = { type, evidence: describeRule(rule) };
        ambiguous = false;
      } else if (match?.type !== type) {
        ambiguous = true;
      }
    }
  }
  return ambiguous ? undefined : match;
}

/** 一次探测的结论（供缓存）：命中必结论；未命中仅在所有 GET 均拿到响应时结论 */
export function concludeEndpointProbe(
  plan: EndpointProbePlan,
  observations: EndpointObservations,
  checkedAt: number = Date.now(),
): EndpointTypeDetection | undefined {
  const match = detectEndpointType(observations);
  if (match) {
    return { checkedAt, type: match.type, evidence: match.evidence };
  }
  if (!observations.models || plan.root.some((probe) => !observations.root[probe.path])) {
    return undefined;
  }
  return { checkedAt };
}
