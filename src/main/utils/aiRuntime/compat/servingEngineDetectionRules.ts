/**
 * servingEngineDetectionRules — 本地 serving-engine 的端点指纹规则表（数据，无 IO）
 *
 * 说明：这些规则等价于各引擎 `detect` 指纹，均为只读 GET（不触发推理），
 * 用来在自定义 provider 未声明端点类型时，从 `/models` 卡片与少量引擎路由推断引擎。
 */

/** 单条端点指纹规则（字段与引擎 detect 规则同构） */
export interface EndpointDetectRule {
  /** `/models` 卡片 owned_by 精确值 */
  ownedBy?: string;
  /** `/models` 卡片必须恰好包含的键集合（顺序无关，数量需一致） */
  entryKeys?: readonly string[];
  /** `/models` 卡片必须包含的键（允许额外键） */
  entryHas?: readonly string[];
  /** 响应头 Server 前缀标识 */
  server?: string;
  /** 响应头名前缀存在性标识 */
  headerPrefix?: string;
  /** 需读取的 root 相对路由（作为探测 GET 路径） */
  get?: string;
  /** 路由响应 JSON 的点分取值路径 */
  jsonKey?: string;
  /** 路由响应 JSON 取值必须精确等于该值 */
  jsonEquals?: unknown;
  /** 路由响应正文前缀（非 JSON 场景） */
  textPrefix?: string;
}

/** 引擎端点类型 → 其多条指纹规则（任一命中即视为该引擎候选） */
export const SERVING_ENGINE_DETECT_RULES: Readonly<
  Record<string, readonly EndpointDetectRule[]>
> = {
  sglang: [{ ownedBy: 'sglang' }],
  'tensorrt-llm': [{ ownedBy: 'tensorrt_llm' }],
  dynamo: [
    // 前端存活探针正文；它代理其他引擎，故强度高于卡片
    { get: '/live', jsonKey: 'message', jsonEquals: 'Service is live' },
    // 前端卡片上 context_window 是可选的，其余由 /live 覆盖
    { ownedBy: 'nvidia', entryHas: ['context_window'] },
  ],
  lmdeploy: [{ ownedBy: 'lmdeploy' }],
  'mlx-lm': [
    // 任何 stdlib 服务都用 BaseHTTP 头，仅配合 mlx-lm 的无 owner 卡片才是本引擎
    { server: 'BaseHTTP/', entryKeys: ['id', 'object', 'created'] },
  ],
  'mistral.rs': [
    // owned_by=local 太泛，用 mistral.rs 自有 system-info 路由佐证
    { ownedBy: 'local', get: '/v1/system/info' },
  ],
  tabbyapi: [
    { ownedBy: 'tabbyAPI' },
    // 未鉴权；同名路由也可能被其他服务占用，用 software.name 精确确认
    { get: '/.well-known/serviceinfo', jsonKey: 'software.name', jsonEquals: 'TabbyAPI' },
  ],
  koboldcpp: [
    { server: 'KoboldCppServer' },
    { ownedBy: 'koboldcpp' },
  ],
  localai: [
    // 无 owner、无 created 的卡片；vLLM 共享 /version 但卡片不同
    { entryKeys: ['id', 'object'], get: '/version', jsonKey: 'version' },
  ],
  xinference: [
    { ownedBy: 'xinference' },
    // 客户端未鉴权的 auth 探针
    { get: '/v1/cluster/auth', jsonKey: 'auth' },
  ],
};

/** 规则字段到证据串属性名的映射（按属性顺序输出） */
export const DETECT_RULE_EVIDENCE_PROPS: ReadonlyArray<
  readonly [keyof EndpointDetectRule, string]
> = [
  ['ownedBy', 'owned-by'],
  ['entryKeys', 'entry-keys'],
  ['entryHas', 'entry-has'],
  ['server', 'server'],
  ['headerPrefix', 'header-prefix'],
  ['get', 'get'],
  ['jsonKey', 'json-key'],
  ['jsonEquals', 'json-equals'],
  ['textPrefix', 'text-prefix'],
];

/** 所有规则读取的 root 相对 GET 路由（去重升序），用于探测计划 */
export const SERVING_ENGINE_ROOT_PATHS: readonly string[] = (() => {
  const paths = new Set<string>();
  for (const type in SERVING_ENGINE_DETECT_RULES) {
    for (const rule of SERVING_ENGINE_DETECT_RULES[type] ?? []) {
      if (rule.get !== undefined) {
        paths.add(rule.get);
      }
    }
  }
  return [...paths].sort();
})();
