/**
 * modelMentionCore — 模型提及语法纯核心（洋葱圈 Core 层，无宿主状态依赖）
 *
 * 提及语法：空白分隔的 `@model:<selector>` 标记（selector 为模型条目 id，
 * 与设置快照 models.entries 的 id 口径一致）；发送前归一化为
 * `<model agent="mN" name="…"/>` 标签，并为首次出现的 selector 分配
 * 会话内伪名（m1、m2…，跳过已占用伪名）。
 * 纯函数无 IO：模型清单、既有授权与已占用伪名均经入参注入，
 * 本轮新增授权由调用方落 model_mention 会话条目。
 */

/** 模型提及记录（agent=会话内伪名；selector=模型条目 id；name=展示名） */
export interface ModelMention {
  /** 会话内伪名（m1、m2…） */
  agent: string;
  /** 模型条目 id（提及选择器） */
  selector: string;
  /** 展示名 */
  name: string;
}

/** 可提及模型条目最小形状（与设置快照模型条目结构兼容，编译期引用） */
export interface ModelMentionCandidate {
  /** 模型条目 id（提及选择器） */
  id: string;
  /** 展示名（缺省回退条目 id） */
  displayName?: string;
}

/** 提及标记正则（空白分隔 token；分组为前导分隔符与选择器；复用前需重置 lastIndex） */
export const MODEL_MENTION_TOKEN_RE = /(^|\s)@model:([^\s@]+)(?=\s|$)/g;

/** 归一化标签正则（分组为伪名与展示名；复用前需重置 lastIndex） */
export const MODEL_MENTION_TAG_RE = /<model agent="(m\d+)" name="([^"]*)"\/>/g;

/** 会话内伪名合法性（m + 数字） */
export const MODEL_MENTION_AGENT_RE = /^m\d+$/;

/** 提及标记 token（选择器 → @model:<selector>） */
export function modelMentionToken(selector: string): string {
  return `@model:${selector}`;
}

/** 归一化标签（提及记录 → <model agent="…" name="…"/>） */
export function modelMentionTag(mention: ModelMention): string {
  return `<model agent="${mention.agent}" name="${mention.name}"/>`;
}

/** 解析归一化标签（标签不含 selector，仅回读伪名与展示名；形状非法返回 null） */
export function parseModelMentionTag(tag: string): Pick<ModelMention, 'agent' | 'name'> | null {
  MODEL_MENTION_TAG_RE.lastIndex = 0;
  const m = MODEL_MENTION_TAG_RE.exec(tag);
  if (!m) {
    return null;
  }
  return { agent: m[1], name: m[2] };
}

/** 展示名格式化：展示名空白裁剪优先，缺省回退条目 id；剔除双引号防标签属性破坏 */
export function modelMentionDisplayName(model: ModelMentionCandidate): string {
  return (model.displayName?.trim() || model.id).replaceAll('"', '');
}

/** 按选择器解析可用模型（精确匹配条目 id，选择器空白裁剪；未命中返回 null） */
export function findMentionableModel(
  selector: string,
  models: readonly ModelMentionCandidate[],
): ModelMentionCandidate | null {
  const key = selector.trim();
  if (!key) {
    return null;
  }
  return models.find((model) => model.id === key) ?? null;
}

/** 提及归一化入参 */
export interface ExpandModelMentionsParams {
  /** 用户文本 */
  text: string;
  /** 可提及模型条目清单（真实设置快照注入） */
  models: readonly ModelMentionCandidate[];
  /** 会话分支内既有授权（伪名与 selector 复用依据；缺省视为无） */
  existingMentions?: readonly ModelMention[];
  /** 已占用伪名（继承记录等；缺省视为无） */
  takenAgents?: readonly string[];
}

/** 提及归一化产出 */
export interface ExpandModelMentionsResult {
  /** 归一化后文本（标记 → 标签；不可解析标记原样保留） */
  text: string;
  /** 全量提及（既有 + 本轮新增，按授权顺序） */
  mentions: ModelMention[];
  /** 本轮新增授权（调用方落 model_mention 条目） */
  addedMentions: ModelMention[];
}

/**
 * 提及归一化：@model: 标记替换为授权标签并登记本轮新增（纯函数）。
 * 选择器未命中模型清单时标记原样保留、不登记；无标记文本原样透传（输出字节不变）。
 */
export function expandModelMentions(params: ExpandModelMentionsParams): ExpandModelMentionsResult {
  const existing = params.existingMentions ?? [];
  const mentions: ModelMention[] = [...existing];
  const addedMentions: ModelMention[] = [];
  const bySelector = new Map<string, ModelMention>();
  for (const mention of existing) {
    bySelector.set(mention.selector, mention);
  }
  const agents = new Set<string>(params.takenAgents ?? []);
  for (const mention of existing) {
    agents.add(mention.agent);
  }
  // info 快速通道：无标记时原文本与既有授权透传（输出字节不变）
  if (!params.text.includes('@model:')) {
    return { text: params.text, mentions, addedMentions };
  }
  // info 分配下一个空闲伪名（m1 起，跳过已占用；分配即占用）
  const nextAgent = (): string => {
    let n = 1;
    while (agents.has(`m${n}`)) {
      n += 1;
    }
    const agent = `m${n}`;
    agents.add(agent);
    return agent;
  };
  MODEL_MENTION_TOKEN_RE.lastIndex = 0;
  const text = params.text.replace(
    MODEL_MENTION_TOKEN_RE,
    (token, delimiter: string, selector: string) => {
      let mention = bySelector.get(selector);
      if (!mention) {
        const model = findMentionableModel(selector, params.models);
        if (!model) {
          return token;
        }
        mention = { agent: nextAgent(), selector, name: modelMentionDisplayName(model) };
        bySelector.set(selector, mention);
        mentions.push(mention);
        addedMentions.push(mention);
      }
      return `${delimiter}${modelMentionTag(mention)}`;
    },
  );
  return { text, mentions, addedMentions };
}

/** 委派说明块渲染：仅本轮新增授权（已知伪名不重复说明）；空列表返回 null 不注入 */
export function renderModelMentionNotice(added: readonly ModelMention[]): string | null {
  if (added.length === 0) {
    return null;
  }
  const lines = added.map(
    (mention) => `- ${modelMentionTag(mention)} → 选择器 ${mention.selector}（用户标记的委派目标模型）`,
  );
  return `<system-notice>\n用户在本轮消息中以 @model: 标记了目标模型，以下为授权记录：\n${lines.join('\n')}\n</system-notice>`;
}
