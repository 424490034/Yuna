/**
 * Adventure 模式的纯提示词与回复解析逻辑：提示词、上下文裁剪、JSON 解析、正文清理与 Markdown 导出。
 */
import {
  MAX_CHOICES,
  MIN_CHOICES,
  PASSAGE_WORDS,
  pathTo,
  type Adventure,
  type AdventureNode,
  type AdventureSetup,
  type AdventureStarter,
  type AdventureState,
  type NodeInput,
  type StateChanges,
  type StatValue,
} from './adventure';
import { cleanProse } from './prose';

// 提示词消息
export interface StoryMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

// 开局消息
export const BEGIN_MESSAGE = 'Begin the story.';
// 丢弃中间段落后插入的占位行
export const LEFT_OUT_LINE = '(Earlier passages left out.)';

// 整个冒险固定的系统提示词
export function systemMessage(setup: AdventureSetup): string {
  const words = PASSAGE_WORDS[setup.length] ?? PASSAGE_WORDS.medium;
  const lines: string[] = [
    'You are the narrator of an interactive story that is played one passage at a time.',
    '',
  ];
  lines.push(`Genre: ${setup.genre.trim() || 'any'}`);
  if (setup.tone.trim()) lines.push(`Tone: ${setup.tone.trim()}`);
  if (setup.premise.trim()) lines.push(`Premise: ${setup.premise.trim()}`);
  lines.push(
    setup.character.trim()
      ? `The reader plays: ${setup.character.trim()}`
      : 'The reader\'s character is not described: invent a fitting one in the opening and keep to it.',
  );
  if (setup.world?.text.trim()) {
    lines.push(
      '',
      'The author\'s notes on the world follow. Use these characters and places; stay consistent with them.',
      '',
      setup.world.text.trim(),
    );
  }
  lines.push(
    '',
    'How to narrate:',
    '- Write in the second person ("you") and the present tense.',
    `- Each passage is about ${words} words.`,
    '- End every passage at a moment where the reader has to decide what to do next.',
    '- Never decide for the reader, never list the choices in the passage and never speak to the reader outside the story.',
    '- Write only the story text: no title, no label, no notes.',
    '- Stay consistent with everything that has already happened and with the tracked state the reader\'s messages give.',
  );
  return lines.join('\n');
}

// 读者这一步的文字描述
export function stepLine(input: NodeInput): string {
  if (input.kind === 'start') return BEGIN_MESSAGE;
  if (input.kind === 'choice') return `The reader chooses: ${input.text.trim()}`;
  return `The reader does: ${input.text.trim()}`;
}

// 属性值转文本
function statText(v: StatValue): string {
  return String(v);
}

// 追踪状态转行
export function stateLines(state: AdventureState): string[] {
  const stats = Object.entries(state.stats).map(([k, v]) => `${k} ${statText(v)}`);
  return [
    `Inventory: ${state.inventory.length ? state.inventory.join('; ') : 'nothing'}`,
    `Stats: ${stats.length ? stats.join('; ') : 'none'}`,
    `Facts: ${state.flags.length ? state.flags.join('; ') : 'none'}`,
  ];
}

// 段落请求的最后一条用户消息
export function passageFinal(input: NodeInput, state: AdventureState): string {
  if (input.kind === 'start') return BEGIN_MESSAGE;
  return [
    stepLine(input),
    '',
    'Current state of the story. The story must stay consistent with this. The character only has these items.',
    ...stateLines(state),
    '',
    'Write the next passage.',
  ].join('\n');
}

// 选项请求的最后一条用户消息
export function choosingFinal(
  setup: AdventureSetup,
  stateBefore: AdventureState,
  opening: boolean,
): string {
  const n = Math.min(MAX_CHOICES, Math.max(MIN_CHOICES, Math.round(setup.choiceCount) || MIN_CHOICES));
  const lines: string[] = [];
  if (!opening) {
    lines.push('State before that passage:', ...stateLines(stateBefore), '');
  }
  lines.push(
    'Now describe what comes after the passage you just wrote, as one JSON object and nothing else:',
    `- "choices": exactly ${n} options for what the reader can do next. Each is short (under about 15 words), starts with a verb and differs clearly from the others. If the story ends in this passage, give an empty list.`,
    '- "ended": true only when the story reaches a real end (a death, a victory, a natural close); otherwise false.',
    '- "changes": what the passage changed in the tracked state. Change only what the passage actually changed. addItems and removeItems list item names; setStats is a list of {name, value} (keep numbers as numbers where they are numbers) and removeStats lists stat names; addFlags and removeFlags list facts that became true or stopped being true.',
  );
  if (opening) {
    lines.push(
      'This is the opening: set a few starting stats and items that fit the story (for example Health, and what the character carries).',
    );
  }
  return lines.join('\n');
}

// 选项回复的 JSON Schema
export function choosingSchema(choiceCount: number): object {
  const strings = { type: 'array', items: { type: 'string' } };
  const n = Math.min(MAX_CHOICES, Math.max(MIN_CHOICES, Math.round(choiceCount) || MIN_CHOICES));
  return {
    type: 'object',
    properties: {
      choices: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        minItems: MIN_CHOICES,
        maxItems: n,
      },
      ended: { type: 'boolean' },
      changes: {
        type: 'object',
        properties: {
          addItems: strings,
          removeItems: strings,
          setStats: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                value: { anyOf: [{ type: 'number' }, { type: 'string' }] },
              },
              required: ['name', 'value'],
            },
          },
          removeStats: strings,
          addFlags: strings,
          removeFlags: strings,
        },
        required: ['addItems', 'removeItems', 'setStats', 'removeStats', 'addFlags', 'removeFlags'],
      },
    },
    required: ['choices', 'ended', 'changes'],
  };
}

// 每批丢弃的段落数
export const DROP_BLOCK = 8;

// 粗略估算消息 token 数
function estimateMessages(messages: StoryMessage[]): number {
  return messages.reduce((n, m) => n + Math.ceil(m.content.length / 4) + 4, 0);
}

// 裁剪后的故事消息
export interface StoryFit {
  messages: StoryMessage[];
  dropped: number;
  tooBig: boolean;
  estimated: boolean;
}

// 把故事裁剪到上下文预算内
export async function fitStory(opts: {
  system: string;
  path: AdventureNode[];
  final: string;
  countMessages: (messages: StoryMessage[]) => Promise<number | null>;
  limit: number;
  keepNewest?: boolean;
}): Promise<StoryFit> {
  const { system, path, final, limit } = opts;
  const n = path.length;

  const build = (
    keepOpening: boolean,
    from: number,
  ): { messages: StoryMessage[]; dropped: number } => {
    const kept: number[] = [];
    if (keepOpening && n > 0) kept.push(0);
    for (let i = Math.max(from, keepOpening ? 1 : 0); i < n; i += 1) kept.push(i);
    const dropped = n - kept.length;
    const messages: StoryMessage[] = [{ role: 'system', content: system }];
    const gapBefore = dropped > 0 ? Math.max(from, keepOpening ? 1 : 0) : -1;
    for (const i of kept) {
      const step = i === 0 ? BEGIN_MESSAGE : stepLine(path[i].input);
      messages.push({
        role: 'user',
        content: i === gapBefore ? `${LEFT_OUT_LINE}\n${step}` : step,
      });
      messages.push({ role: 'assistant', content: path[i].text });
    }
    messages.push({
      role: 'user',
      content: gapBefore === n ? `${LEFT_OUT_LINE}\n${final}` : final,
    });
    return { messages, dropped };
  };

  const candidates: { keepOpening: boolean; from: number }[] = [];
  for (let d = 0; ; d += DROP_BLOCK) {
    const from = 1 + d;
    if (d > 0 && from > n - 1) break;
    candidates.push({ keepOpening: true, from });
  }
  for (let from = DROP_BLOCK; from < n - 1; from += DROP_BLOCK) {
    candidates.push({ keepOpening: false, from });
  }
  candidates.push({ keepOpening: false, from: Math.max(0, n - 1) });
  if (!opts.keepNewest) {
    candidates.push({ keepOpening: false, from: n });
  }

  let estimated = false;
  let last = build(true, 1);
  for (const c of candidates) {
    last = build(c.keepOpening, c.from);
    let tokens: number | null = null;
    try {
      tokens = await opts.countMessages(last.messages);
    } catch {
      tokens = null;
    }
    if (tokens === null) {
      estimated = true;
      tokens = estimateMessages(last.messages);
    }
    if (tokens <= limit) {
      return { messages: last.messages, dropped: last.dropped, tooBig: false, estimated };
    }
  }
  return { messages: last.messages, dropped: last.dropped, tooBig: true, estimated };
}

// 选项回复
export interface ChoosingReply {
  choices: string[];
  ended: boolean;
  changes: StateChanges;
}

// 选项回复解析结果
export type ChoosingParse =
  | { ok: true; value: ChoosingReply; warnings: string[] }
  | { ok: false; error: string };

// 是否为非数组对象
function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// 从 start 处截取配对的 JSON 对象文本
function balancedAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

// 尝试解析 JSON
function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// 从回复中找出 JSON 对象
function findJson(raw: string): unknown {
  const text = raw.trim();
  const whole = tryParse(text);
  if (isObj(whole) || Array.isArray(whole)) return whole;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) {
    const v = tryParse(fenced[1].trim());
    if (isObj(v) || Array.isArray(v)) return v;
  }
  let firstObject: unknown;
  for (let i = text.indexOf('{'); i !== -1; i = text.indexOf('{', i + 1)) {
    const piece = balancedAt(text, i);
    if (!piece) continue;
    const v = tryParse(piece);
    if (!isObj(v)) continue;
    if ('choices' in v || 'ended' in v || 'changes' in v) return v;
    firstObject ??= v;
  }
  return firstObject;
}

// 列表项前缀
const LIST_MARKER = /^\s*(?:[-*•]+|\d+[.):]|[A-Da-d][.)])\s+/;

// 清理单个选项
function cleanChoice(s: string): string {
  let t = s.replace(LIST_MARKER, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[*_"'“‘]+/, '').replace(/[*_"'”’]+$/, '').trim();
  return t.length > 300 ? `${t.slice(0, 299).trimEnd()}…` : t;
}

// 清理并去重选项
function cleanChoices(list: unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const text =
      typeof item === 'string'
        ? item
        : isObj(item) && typeof item.text === 'string'
          ? item.text
          : '';
    const c = cleanChoice(text);
    if (!c || seen.has(c.toLowerCase())) continue;
    seen.add(c.toLowerCase());
    out.push(c);
  }
  return out;
}

// 字符串数组归一化
function strings(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
  return list
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean);
}

// 属性值归一化
function statValue(v: unknown): StatValue | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return undefined;
    return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
  }
  return undefined;
}

// 属性设置归一化
function setStats(v: unknown): { name: string; value: StatValue }[] {
  const entries: [unknown, unknown][] = Array.isArray(v)
    ? v.filter(isObj).map((o) => [o.name, o.value] as [unknown, unknown])
    : isObj(v)
      ? Object.entries(v)
      : [];
  const out: { name: string; value: StatValue }[] = [];
  for (const [name, value] of entries) {
    const val = statValue(value);
    if (typeof name !== 'string' || !name.trim() || val === undefined) continue;
    out.push({ name: name.trim(), value: val });
  }
  return out;
}

// 把模型返回的 changes 归一化
export function normalizeChanges(v: unknown): StateChanges {
  const o = isObj(v) ? v : {};
  return {
    addItems: strings(o.addItems),
    removeItems: strings(o.removeItems),
    setStats: setStats(o.setStats),
    removeStats: strings(o.removeStats),
    addFlags: strings(o.addFlags),
    removeFlags: strings(o.removeFlags),
  };
}

// 解析选项回复
export function parseChoosing(raw: string, choiceCount: number): ChoosingParse {
  const warnings: string[] = [];
  const found = findJson(raw);
  let obj: Record<string, unknown> | null = null;
  if (isObj(found)) obj = found;
  else if (Array.isArray(found)) obj = { choices: found };
  if (!obj) {
    const lines = raw.split(/\r?\n/).filter((l) => LIST_MARKER.test(l));
    if (lines.length >= MIN_CHOICES) {
      obj = { choices: lines };
      warnings.push(
        'The reply was not in the expected format; the choices were read from its list and no state changes were made.',
      );
    } else return { ok: false, error: 'The reply could not be read.' };
  }
  const ended =
    obj.ended === true ||
    (typeof obj.ended === 'string' && obj.ended.trim().toLowerCase() === 'true');
  const n = Math.min(MAX_CHOICES, Math.max(MIN_CHOICES, Math.round(choiceCount) || MIN_CHOICES));
  const choices = ended
    ? []
    : cleanChoices(
        Array.isArray(obj.choices)
          ? obj.choices
          : typeof obj.choices === 'string'
            ? [obj.choices]
            : [],
      ).slice(0, n);
  if (!ended && !choices.length) return { ok: false, error: 'The reply had no choices.' };
  return {
    ok: true,
    value: { choices, ended, changes: normalizeChanges(obj.changes) },
    warnings,
  };
}

// 段落标签
const PASSAGE_LABEL =
  /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?passage(?:\s+\d+)?(?:\*\*|__)?(?:\s*[:\-–—.]\s*|[ \t]*\n\s*)(?:\*\*|__)?\s*/i;
// 选项标题
const CHOICE_HEADER =
  /^\W*(?:your\s+)?(?:choices|options|what\s+(?:do|will|would)\s+you\s+(?:do|choose)(?:\s+next)?)\W*$/i;
// 列表行
const LIST_LINE = /^\s*(?:[-*•]+|\d+[.):]|[A-Da-d][.)])\s+\S/;

// 去掉正文末尾多写的选项列表
function stripChoiceList(text: string): string {
  const lines = text.split('\n');
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end -= 1;
  let start = end;
  let items = 0;
  while (start > 0) {
    const l = lines[start - 1];
    if (LIST_LINE.test(l)) {
      items += 1;
      start -= 1;
    } else if (!l.trim() && items > 0) start -= 1;
    else break;
  }
  if (items < MIN_CHOICES) return text;
  let head = start;
  while (head > 0 && !lines[head - 1].trim()) head -= 1;
  if (head > 0 && CHOICE_HEADER.test(lines[head - 1].trim())) head -= 1;
  else head = start;
  return lines.slice(0, head).join('\n').trim();
}

// 清理段落正文
export function cleanPassage(raw: string): string {
  let t = cleanProse(raw);
  for (let round = 0; round < 3; round += 1) {
    const before = t;
    t = t.replace(PASSAGE_LABEL, '').trim();
    t = stripChoiceList(t).trim();
    t = t.replace(/^["“]([^"“”]*)["”]$/, '$1').trim();
    if (t === before) break;
  }
  return t;
}

// 导出 Markdown 故事
export function exportMarkdown(adv: Adventure, nodeId: string | null): string {
  const path = pathTo(adv, nodeId);
  const head = [`# ${adv.setup.title}`, ''];
  const meta = [adv.setup.genre.trim(), adv.setup.world ? `From the Writing project ${adv.setup.world.title}` : '']
    .filter(Boolean)
    .join(' · ');
  if (meta) head.push(`*${meta}*`, '');
  const parts: string[] = [];
  path.forEach((n, i) => {
    if (i > 0) {
      if (n.input.kind === 'choice') parts.push(`*You chose: ${n.input.text.trim()}*`);
      else if (n.input.kind === 'action') parts.push(`*You: ${n.input.text.trim()}*`);
    }
    parts.push(n.text.trim());
  });
  if (path.length && path[path.length - 1].ended) parts.push('**The end.**');
  return `${head.join('\n')}\n${parts.join('\n\n')}\n`;
}

// Windows 保留文件名
const RESERVED_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

// 生成导出文件名
export function exportFileName(title: string): string {
  // eslint-disable-next-line no-control-regex
  let base = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  base = base.replace(/[. ]+$/, '').slice(0, 80).trim();
  if (!base) base = 'Adventure';
  if (RESERVED_NAMES.test(base)) base = `${base}_`;
  return `${base}.md`;
}

// 复制世界设定的字符上限
export const WORLD_CAP = 12000;
// 大纲字符上限
const OUTLINE_CAP = 3000;

// 写作项目世界来源
export interface WorldSource {
  title: string;
  chapters: { title: string; summary: string }[];
  bible: { name: string; kind: string; body: string }[];
}

// 条目类型排序
const KIND_ORDER = ['character', 'place'];

// 把写作项目的设定整理为纯文本
export function worldDigest(src: WorldSource, cap = WORLD_CAP): string {
  const parts: string[] = [];
  let used = 0;
  const add = (text: string): boolean => {
    const cost = text.length + (parts.length ? 2 : 0);
    if (used + cost > cap) return false;
    parts.push(text);
    used += cost;
    return true;
  };
  const outline: string[] = [];
  let outlineLen = 0;
  for (const c of src.chapters) {
    const s = c.summary.trim();
    if (!s) continue;
    const line = `- ${c.title.trim() || 'Chapter'}: ${s}`;
    if (outlineLen + line.length > OUTLINE_CAP) break;
    outline.push(line);
    outlineLen += line.length + 1;
  }
  if (outline.length) add(`The project "${src.title}" so far:\n${outline.join('\n')}`);
  const rank = (kind: string): number => {
    const i = KIND_ORDER.indexOf(kind);
    return i === -1 ? KIND_ORDER.length : i;
  };
  const entries = src.bible
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e.kind) - rank(b.e.kind) || a.i - b.i)
    .map((x) => x.e);
  let included = 0;
  for (const e of entries) {
    const body = e.body.trim();
    const text = `## ${e.name.trim()} (${e.kind})\n${body}`.trim();
    if (add(text)) included += 1;
  }
  if (!included && entries.length) {
    const e = entries[0];
    const head = `## ${e.name.trim()} (${e.kind})\n`;
    const room = cap - used - head.length - (parts.length ? 2 : 0) - 1;
    if (room > 200) parts.push(`${head}${e.body.trim().slice(0, room).trimEnd()}…`);
  }
  return parts.join('\n\n');
}

// 预设开局
export const ADVENTURE_STARTERS: AdventureStarter[] = [
  {
    id: 'starter-fantasy',
    title: 'The Lantern Road',
    genre: 'Fantasy',
    premise:
      'The last lighthouse keeper of a drowned kingdom finds a map that leads to a lantern which, they say, can raise the sea floor. Three guilds want it, and so does something older.',
    character: 'Wren, a stubborn young lamplighter who has never left the coast',
    tone: 'Adventurous, with dry humour',
  },
  {
    id: 'starter-scifi',
    title: 'Quiet Ship',
    genre: 'Science fiction',
    premise:
      'You wake from cold sleep on a colony ship that should still be a century from landing. The corridors are empty, the logs have been wiped, and something in the cargo hold is knocking.',
    character: 'Ilan Voss, the ship\'s junior engineer',
    tone: 'Tense and thoughtful',
  },
  {
    id: 'starter-noir',
    title: 'The Blue Envelope',
    genre: 'Mystery / noir',
    premise:
      'A rainy night in a port city. A stranger leaves a blue envelope on your desk and a name written in your late partner\'s handwriting. By morning, two people who read it are dead.',
    character: 'Dana Marsh, a tired private detective with a bad knee and a good memory',
    tone: 'Hard-boiled, moody',
  },
  {
    id: 'starter-horror',
    title: 'The Guest Room',
    genre: 'Horror',
    premise:
      'You inherit your grandmother\'s house in a village that has no road signs. The guest room is made up for someone who is expected tonight, and your grandmother left a note saying not to open the door for them.',
    character: 'Sam, a practical nurse who does not believe in ghosts',
    tone: 'Slow-burning dread',
  },
  {
    id: 'starter-cosy',
    title: 'The Bakery at the End of the Lane',
    genre: 'Cosy fantasy',
    premise:
      'You have just taken over a small bakery in a village where the ovens are known to be a little magical. Today the first customer is a very polite dragon with a cold, and the village fair is in three days.',
    character: 'Poppy Quill, a new baker who is better at bread than at secrets',
    tone: 'Warm, gentle and funny',
  },
  {
    id: 'starter-pirate',
    title: 'The Salt-Eaten Crown',
    genre: 'Pirate adventure',
    premise:
      'Your captain has died and left you a ship with a leaking hull, a crew that argues about everything, and a treasure map that only makes sense at low tide. A navy frigate is already on the horizon.',
    character: 'Mara "Quickknife" Delgado, first mate turned reluctant captain',
    tone: 'Swashbuckling and lively',
  },
  {
    id: 'starter-apocalypse',
    title: 'Beyond the Greenline',
    genre: 'Post-apocalyptic',
    premise:
      'Thirty years after the collapse, your settlement\'s last well is running dry. A trader tells you of a valley past the Greenline where the water still runs clear, if you can get past the people who guard it.',
    character: 'Joss, a scavenger who knows every ruin within two days\' walk',
    tone: 'Gritty but hopeful',
  },
  {
    id: 'starter-heist',
    title: 'The Glass Vault',
    genre: 'Heist',
    premise:
      'A museum that has never been robbed is about to open its new wing, and someone has hired you to take one painting. Your crew has one night, one blueprint with a mistake in it, and one member who is not who they say they are.',
    character: 'Nico Frey, the crew\'s planner, who always has a second plan',
    tone: 'Slick, clever, a little tongue-in-cheek',
  },
];

// 中文预设开局：与英文预设保持相同 id，切换语言时只替换文案
export const ADVENTURE_STARTERS_ZH: AdventureStarter[] = [
  {
    id: 'starter-fantasy',
    title: '提灯之路',
    genre: '奇幻',
    premise:
      '沉没王国最后的灯塔看守人发现了一张地图，地图指向一盏传说中能升起海床的灯。三个行会都想得到它，某个更古老的存在也一样。',
    character: '蕾恩，倔强的年轻点灯人，从未离开过海岸',
    tone: '充满冒险，带一点冷幽默',
  },
  {
    id: 'starter-scifi',
    title: '寂静号',
    genre: '科幻',
    premise:
      '你在殖民舰的冬眠中醒来，距离着陆本应还有一个世纪。走廊空无一人，日志已被抹去，货舱里有什么东西正在敲击。',
    character: '伊兰·沃斯，舰上的初级工程师',
    tone: '紧张而富有思辨',
  },
  {
    id: 'starter-noir',
    title: '蓝色信封',
    genre: '悬疑 / 黑色',
    premise:
      '雨夜的港口城市。一名陌生人把蓝色信封留在你的桌上，里面写着已故搭档笔迹的名字。到天亮时，读过它的两个人都死了。',
    character: '达娜·马什，疲惫的私家侦探，膝盖不好但记性极佳',
    tone: '冷硬、忧郁',
  },
  {
    id: 'starter-horror',
    title: '客房',
    genre: '恐怖',
    premise:
      '你继承了祖母在乡下的房子，那里的村庄没有路牌。客房已经为今晚要来的人铺好，祖母留下纸条，说千万不要给那个人开门。',
    character: '萨姆，务实的护士，不相信鬼魂',
    tone: '缓慢累积的不安',
  },
  {
    id: 'starter-cosy',
    title: '巷尾面包店',
    genre: '温馨奇幻',
    premise:
      '你刚接手小村里的一间面包店，这里的烤炉据说有点魔法。今天的第一位客人是一条感冒的礼貌小龙，而村子集市三天后就要开始。',
    character: '波比·奎尔，新来的面包师，做面包比保守秘密更在行',
    tone: '温暖、轻柔又幽默',
  },
  {
    id: 'starter-pirate',
    title: '盐蚀王冠',
    genre: '海盗冒险',
    premise:
      '船长死了，留给你一艘漏水的船、一群什么都爱争执的船员，以及一张只有退潮时才看得懂的地图。海军护卫舰已经出现在地平线上。',
    character: '玛拉·“快刀”·德尔加多，从大副变成不太情愿的船长',
    tone: '热血、轻快',
  },
  {
    id: 'starter-apocalypse',
    title: '绿线之外',
    genre: '末世',
    premise:
      '崩溃后的第三十年，定居点的最后一口井快要干了。一名商人说，绿线之外的山谷里仍有清澈的水，只要你能穿过守卫那里的人。',
    character: '乔斯，拾荒者，两天脚程内的每一处废墟都认得',
    tone: '粗粝但仍怀希望',
  },
  {
    id: 'starter-heist',
    title: '玻璃金库',
    genre: '劫案',
    premise:
      '一座从未失窃的博物馆即将开放新展厅，有人雇你去偷一幅画。你的团队只有一个晚上、一张有错误的蓝图，以及一个身份不明的人。',
    character: '尼科·弗雷，团队策划者，总留有第二套方案',
    tone: '利落、狡黠，带点玩世不恭',
  },
];

// 按当前界面语言返回预设：中文环境用中文，其余语言默认英文
export function getAdventureStarters(locale: string | null | undefined): AdventureStarter[] {
  return (locale ?? '').toLowerCase().startsWith('zh') ? ADVENTURE_STARTERS_ZH : ADVENTURE_STARTERS;
}
