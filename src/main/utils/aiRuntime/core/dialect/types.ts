/**
 * 行内工具协议（公开格式）
 *
 * 口径：
 * - 工具定义以文本目录注入提示词；模型以文本块回写调用（不依赖提供方私有协议）；
 * - 标记必须足够独特，便于增量解析与泄漏检出；
 * - 协议块在用户可见文本中一律视为泄漏，必须修复后才可展示。
 */

/** 工具定义 */
export interface DialectToolDefinition {
  /** 工具名 */
  name: string;
  /** 描述 */
  description?: string;
  /** 参数 JSON Schema */
  parameters?: unknown;
}

/** 工具调用 */
export interface DialectToolCall {
  /** 工具名 */
  name: string;
  /** 参数（解析成功时为对象；失败时为原始文本） */
  args: unknown;
  /** 参数 JSON 是否解析成功 */
  valid: boolean;
}

/** 协议方言标识 */
export type DialectId =
  | 'yuan'
  | 'anthropic'
  | 'qwen'
  | 'hermes'
  | 'deepseek'
  | 'glm'
  | 'kimi'
  | 'mistral'
  | 'llama'
  | 'phi'
  | 'gemma'
  | 'cohere'
  | 'aly'
  | 'minimax'
  | 'harmony'
  | 'gemini';

/** 调用块形状 */
export type DialectShape =
  | 'attribute-xml'
  | 'anthropic-xml'
  | 'json-tag'
  | 'deepseek-token'
  | 'kimi-token'
  | 'glm-key-value'
  | 'harmony-channel'
  | 'gemini-code';

/** 方言标记与调用形状 */
export interface DialectProfile {
  /** 方言标识 */
  id: DialectId;
  /** 工具目录开始 */
  catalogOpen: string;
  /** 工具目录结束 */
  catalogClose: string;
  /** 调用开始标记 */
  callOpen: string;
  /** 调用结束标记 */
  callClose: string;
  /** 调用块形状 */
  shape: DialectShape;
  /** 参数分隔标记（deepseek/kimi：名字与 JSON 参数之间的定界符） */
  argSeparator?: string;
  /** 键值对参数标记（glm：arg_key/arg_value 四件套） */
  argKeyOpen?: string;
  /** 键值对参数标记（glm） */
  argKeyClose?: string;
  /** 键值对参数标记（glm） */
  argValueOpen?: string;
  /** 键值对参数标记（glm） */
  argValueClose?: string;
  /** 区段包装标记对（结构块，解码丢弃、泄漏整段修复） */
  wrappers?: readonly (readonly [string, string])[];
  /**
   * 原生标记对（仅参与泄漏修复，不参与解码/编码/半帧保留）：
   * 形状异构的方言（mistral/gemma/cohere 等）本阶段回落默认协议运行，
   * 其原生标记体系在此登记，模型重放原生形态时可整段修复。
   */
  leakMarkers?: readonly (readonly [string, string])[];
}

/** 本仓公开协议标记（目录注入与默认方言） */
export const DIALECT_MARKERS = Object.freeze({
  /** 工具目录开始 */
  catalogOpen: '<tool_catalog>',
  /** 工具目录结束 */
  catalogClose: '</tool_catalog>',
  /** 单个工具开始前缀 */
  toolOpen: '<tool name="',
  /** 工具调用开始前缀 */
  callOpen: '<tool_call name="',
  /** 工具调用结束 */
  callClose: '</tool_call>',
});

/** 方言目录（常用 provider 的调用形状） */
export const DIALECT_PROFILES: Readonly<Record<DialectId, DialectProfile>> = Object.freeze({
  yuan: {
    id: 'yuan',
    catalogOpen: DIALECT_MARKERS.catalogOpen,
    catalogClose: DIALECT_MARKERS.catalogClose,
    callOpen: DIALECT_MARKERS.callOpen,
    callClose: DIALECT_MARKERS.callClose,
    shape: 'attribute-xml',
  },
  anthropic: {
    id: 'anthropic',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<invoke name="',
    callClose: '</invoke>',
    shape: 'anthropic-xml',
  },
  qwen: {
    id: 'qwen',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'json-tag',
  },
  hermes: {
    id: 'hermes',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'json-tag',
  },
  deepseek: {
    id: 'deepseek',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<｜tool▁call▁begin｜>',
    callClose: '<｜tool▁call▁end｜>',
    shape: 'deepseek-token',
    argSeparator: '<｜tool▁sep｜>',
    wrappers: [['<｜tool▁calls▁begin｜>', '<｜tool▁calls▁end｜>']],
  },
  glm: {
    id: 'glm',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'glm-key-value',
    argKeyOpen: '<arg_key>',
    argKeyClose: '</arg_key>',
    argValueOpen: '<arg_value>',
    argValueClose: '</arg_value>',
  },
  kimi: {
    id: 'kimi',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<|tool_call_begin|>',
    callClose: '<|tool_call_end|>',
    shape: 'kimi-token',
    argSeparator: '<|tool_call_argument_begin|>',
    wrappers: [['<|tool_calls_section_begin|>', '<|tool_calls_section_end|>']],
  },
  // info llama/phi 端侧部署生态的主流标签 JSON 形状与 qwen/hermes 同构，走参数化全量语义
  llama: {
    id: 'llama',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'json-tag',
  },
  phi: {
    id: 'phi',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<tool_call>',
    callClose: '</tool_call>',
    shape: 'json-tag',
  },
  // info 以下四方言原生形状异构（前缀数组/独立令牌/JSON 字典等）：
  // info 本阶段回落默认协议运行（teaching/解析/历史编码同 yuan），原生标记仅登记泄漏修复
  mistral: {
    id: 'mistral',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: DIALECT_MARKERS.callOpen,
    callClose: DIALECT_MARKERS.callClose,
    shape: 'attribute-xml',
    leakMarkers: [['[TOOL_CALLS][', ']']],
  },
  gemma: {
    id: 'gemma',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: DIALECT_MARKERS.callOpen,
    callClose: DIALECT_MARKERS.callClose,
    shape: 'attribute-xml',
    leakMarkers: [['<|tool_call>', '<tool_call|>']],
  },
  cohere: {
    id: 'cohere',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: DIALECT_MARKERS.callOpen,
    callClose: DIALECT_MARKERS.callClose,
    shape: 'attribute-xml',
    leakMarkers: [
      ['{"tool_calls"', ']}'],
      ["{'tool_calls'", ']}'],
    ],
  },
  // info aly 原生形状未知：保守登记同族通用形状（标签 JSON 族通用调用标记，不虚构专属标记）；
  // info in-band 重放前由泄漏守卫按已知形状全集探测，实测出原生形状后再替换登记
  aly: {
    id: 'aly',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: DIALECT_MARKERS.callOpen,
    callClose: DIALECT_MARKERS.callClose,
    shape: 'attribute-xml',
    leakMarkers: [['<tool_call>', '</tool_call>']],
  },
  // info MiniMax：`<minimax:tool_call>` 包裹一组 `<invoke>/<parameter>`（与 anthropic 同构），
  // info 结果以 `<function_results>` 块返回，仅参与泄漏修复
  minimax: {
    id: 'minimax',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<invoke name="',
    callClose: '</invoke>',
    shape: 'anthropic-xml',
    wrappers: [['<minimax:tool_call>', '</minimax:tool_call>']],
    leakMarkers: [['<function_results>', '</function_results>']],
  },
  // info Harmony（gpt-oss）：调用以 `<|start|>assistant<|channel|>commentary to=functions.NAME<|message|>JSON<|call|>`
  harmony: {
    id: 'harmony',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '<|start|>assistant<|channel|>commentary to=functions.',
    callClose: '<|call|>',
    shape: 'harmony-channel',
    // info 私有推理与结果消息若出现在可见文本即为泄漏；可见 commentary 前言正文保留
    leakMarkers: [
      ['<|start|>assistant<|channel|>analysis', '<|end|>'],
      ['<|start|>functions.', '<|end|>'],
    ],
  },
  // info Gemini/Gemma 3：```tool_code 围栏内 Python 调用；thinking/tool_outputs 均为非可见块
  gemini: {
    id: 'gemini',
    catalogOpen: '<tool_catalog>',
    catalogClose: '</tool_catalog>',
    callOpen: '```tool_code',
    callClose: '```',
    shape: 'gemini-code',
    leakMarkers: [
      ['```thinking', '```'],
      ['```tool_outputs', '```'],
    ],
  },
});

/**
 * 取方言配置（未知标识回落本仓默认方言）
 *
 * @param id 方言标识
 * @returns 方言配置
 */
export function getDialectProfile(id: DialectId | undefined): DialectProfile {
  return DIALECT_PROFILES[id ?? 'yuan'] ?? DIALECT_PROFILES.yuan;
}

/** 全部方言（泄漏扫描用） */
export const ALL_DIALECT_PROFILES: readonly DialectProfile[] = Object.freeze(
  Object.values(DIALECT_PROFILES),
);

/**
 * 按模型/厂商选择方言（未知回落本仓默认）
 *
 * @param vendorId 厂商标识
 * @param modelId 模型标识
 * @returns 方言标识
 */
export function resolveDialectIdForModel(vendorId?: string, modelId?: string): DialectId {
  const probe = `${vendorId ?? ''} ${modelId ?? ''}`.toLowerCase();
  if (probe.includes('anthropic') || probe.includes('claude')) {
    return 'anthropic';
  }
  if (probe.includes('qwen')) {
    return 'qwen';
  }
  if (probe.includes('hermes') || probe.includes('nous')) {
    return 'hermes';
  }
  // info 已登记三方言：探测命中走对应调用形状，其余回落本仓默认协议
  if (probe.includes('deepseek')) {
    return 'deepseek';
  }
  if (probe.includes('glm') || probe.includes('zhipu')) {
    return 'glm';
  }
  if (probe.includes('kimi') || probe.includes('moonshot')) {
    return 'kimi';
  }
  // info MiniMax / Harmony（gpt-oss）文本协议探测
  if (probe.includes('minimax')) {
    return 'minimax';
  }
  if (probe.includes('harmony') || probe.includes('gpt-oss') || probe.includes('gpt_oss')) {
    return 'harmony';
  }
  // info 第二阶段六方言探测（命中各自调用形状或回落声明，未命中继续回落默认协议）
  if (probe.includes('mistral') || probe.includes('mixtral') || probe.includes('pixtral')) {
    return 'mistral';
  }
  if (probe.includes('llama')) {
    return 'llama';
  }
  if (probe.includes('phi-') || probe.includes('phi3') || probe.includes('phi4')) {
    return 'phi';
  }
  if (probe.includes('gemini')) {
    return 'gemini';
  }
  if (probe.includes('gemma')) {
    return 'gemma';
  }
  if (probe.includes('cohere') || probe.includes('command-r') || probe.includes('command-a')) {
    return 'cohere';
  }
  if (/(^|[^a-z0-9])aly([^a-z0-9]|$)/u.test(probe)) {
    return 'aly';
  }
  return 'yuan';
}

/**
 * 判定文本中是否存在任一协议标记（廉价预检）
 *
 * @param text 文本
 * @returns 是否含标记
 */
export function containsDialectMarker(text: string): boolean {
  return (
    text.includes('<tool') ||
    text.includes('</tool') ||
    text.includes('<invoke') ||
    text.includes('</invoke') ||
    text.includes('<｜tool') ||
    text.includes('<|tool_call') ||
    text.includes('<minimax:tool_call') ||
    text.includes('```tool_code') ||
    text.includes('<|start|>') ||
    text.includes('[TOOL_CALLS]')
  );
}

/**
 * 转义工具参数中的调用结束标记，防止参数正文提前闭合调用块
 *
 * @param text 原始文本
 * @param profile 方言配置
 * @returns 转义后文本
 */
export function escapeDialectText(text: string, profile: DialectProfile): string {
  if (profile.shape === 'json-tag') {
    // info JSON 字符串内 `\/` 与 `/` 等价：转义后仍可被 JSON.parse 还原
    return text.split(profile.callClose).join(profile.callClose.replace('/', '\\/'));
  }
  if (profile.shape === 'harmony-channel') {
    // info JSON 字符串内 `\u003c` 可还原为 `<`：转义后仍可被 JSON.parse 还原
    return text.split(profile.callClose).join(`\\u003c${profile.callClose.slice(1)}`);
  }
  if (
    profile.shape === 'deepseek-token' ||
    profile.shape === 'kimi-token' ||
    profile.shape === 'glm-key-value'
  ) {
    // info 三方言令牌形状参数保真透传（嵌入标记由解码侧状态门控消化，不引入无法还原的转义）
    return text;
  }
  return text.split(profile.callClose).join(`&lt;${profile.callClose.slice(1)}`);
}

/** JSON 标签类方言的通用调用指引（qwen/hermes/llama/phi 共用，纯文本不影响线格式） */
const JSON_TAG_GUIDE: readonly string[] = [
  '格式说明：',
  '每个工具调用写成单个调用块，函数名与开始标签同行。',
  '参数写成一个 JSON 对象，键与字符串值用双引号。',
  '参数值按字面文本读取，不要做 HTML 转义；只有正文自身的结束标签是保留的。',
  '非字符串值写合法 JSON。',
  '多个调用写成连续的调用块。',
  '工具结果稍后以结果块返回，按调用顺序读取；不要自行输出结果块。',
  '必须写完整调用后再停止，禁止先宣布要调用工具却未输出调用块就停止。',
];

/** 各方言教学指引（纯文本，仅进入系统提示段；不参与线格式编码与解析） */
export const DIALECT_GUIDES: Partial<Record<DialectId, readonly string[]>> = {
  anthropic: [
    '格式说明：',
    '每个工具调用写成单个 <invoke> 元素，参数以 <parameter> 子元素承载。',
    'name 必须与目录中的函数名一致。',
    '参数值按字面文本读取，不要做 HTML 转义；只有正文自身的 </parameter> 结束标签是保留的。',
    '非字符串值写合法 JSON；仅当需要强制把某值按 JSON 字符串解析时，才给参数加 string="false"。',
    '多个调用写成连续的 <invoke>…</invoke> 块。',
    '工具结果稍后以 <tool_response> 块返回，按调用顺序读取；不要自行输出 <tool_response>。',
    '必须写完整调用后再停止，禁止先宣布要调用工具却未输出调用块就停止。',
  ],
  qwen: JSON_TAG_GUIDE,
  hermes: JSON_TAG_GUIDE,
  llama: JSON_TAG_GUIDE,
  phi: JSON_TAG_GUIDE,
  deepseek: [
    '格式说明：',
    '每个工具调用写成单个调用块，函数名与分隔符后接一个 JSON 参数对象。',
    '参数键与字符串值用双引号；非字符串值写合法 JSON；不要做 HTML 转义。',
    '私有推理放在思维标记中，不要把工具调用放进思维标记。',
    '工具结果稍后以输出令牌返回，按调用顺序读取；不要自行输出结果令牌。',
    '必须写完整调用后再停止，禁止先宣布要调用工具却未输出调用块就停止。',
  ],
  glm: [
    '格式说明：',
    '每个工具调用写成单个调用块，函数名与开始标签同行。',
    '每个参数写成一对 <arg_key>名称</arg_key><arg_value>值</arg_value>；未设置的可选参数省略。',
    '<arg_value> 正文按字面文本读取，不要做 HTML 转义；只有正文自身的 </arg_value> 结束标签是保留的。',
    '非字符串值写合法 JSON。',
    '多个调用写成连续的调用块。',
    '需要私有推理时放在思维标记中，不要把工具调用放进思维标记。',
    '工具结果稍后以结果块返回，按调用顺序读取；不要自行输出结果块。',
    '必须写完整调用后再停止，禁止先宣布要调用工具却未输出调用块就停止。',
  ],
  kimi: [
    '格式说明：',
    '一轮中的全部调用放在同一个区段内；每个调用是固定形式的 functions.NAME:INDEX 标识，后接一个 JSON 参数对象。',
    'NAME 必须与目录中的函数名完全一致。',
    '参数必须是一个 JSON 对象，键使用双引号。',
    '参数只使用普通 JSON 字符串转义，不要做 HTML 转义。',
    '多个调用写成同一个区段内连续的调用块，INDEX 从 0 递增。',
    '支持时，私有推理放在思维标记中，且不要放进工具调用。',
    '工具结果稍后以返回轮返回，按调用顺序读取；不要自行输出返回轮。',
    '必须写完整调用后再停止，禁止先宣布要调用工具却未输出调用块就停止。',
  ],
  minimax: [
    '格式说明：',
    '每个调用块用 <minimax:tool_call> 包裹，内部每个调用是一个 <invoke name="函数名">。',
    '每个参数写成 <parameter name="参数名">值</parameter>；字符串按字面文本，不要做 HTML 转义，只有正文自身的 </parameter> 结束标签是保留的。',
    '列表与对象参数写合法 JSON。',
    '多个调用写成同一个包裹块内连续的 <invoke>…</invoke>。',
    '工具结果稍后以 <function_results> 返回，按调用顺序读取；不要自行输出 <function_results>。',
    '必须写完整调用后再停止，禁止先宣布要调用工具却未输出调用块就停止。',
  ],
  harmony: [
    '格式说明：',
    '每个工具调用写成一条发给函数的消息：<|start|>assistant<|channel|>commentary to=functions.函数名<|message|>{"参数":"值"}<|call|>。',
    '函数名必须与目录一致；消息体是一个 JSON 对象。',
    '参数只使用普通 JSON 字符串转义，不要做 HTML 转义。',
    '私有推理放在 analysis 通道，禁止把工具调用放进 analysis。',
    '多个调用写成连续的多条调用消息。',
    '工具结果稍后以 functions.函数名 发回的消息返回，按调用顺序读取；不要自行输出结果消息。',
    '必须写完整调用后再输出 <|call|> 并停止，禁止先宣布要调用工具却没有完整调用消息。',
  ],
  gemini: [
    '格式说明：',
    '把工具调用写成 ```tool_code 围栏内的 Python 调用：default_api.函数名(参数="值", 计数=2)。',
    '参数值使用 Python 字面量：字符串、数字、True/False/None、列表、字典。',
    '多个调用写成多行，或包成一个 Python 列表 [default_api.甲(...), default_api.乙(...)]，放在同一个围栏内。',
    '私有推理放在另一个 ```thinking 围栏内，不要放进 tool_code。',
    '工具结果稍后以 ```tool_outputs 围栏返回，按调用顺序读取；不要自行输出该围栏。',
    '必须写完整的调用围栏后再停止，禁止先宣布要调用工具却没有 tool_code 围栏。',
  ],
};
