/**
 * personaCardCodec — SillyTavern V1/V2/V3 角色卡解析、归一、编译与导出。
 *
 * 仅做文本与字节处理，不执行卡内的 STscript / EJS / regex。
 */
import type {
  PersonaCardContainer,
  PersonaCardSummary,
  PersonaConfig,
  PersonaFileSet,
} from './personaTypes';

/** 归一后的角色卡数据 */
export interface SillyTavernCardData {
  /** 角色名 */
  name: string;
  /** 角色描述 */
  description: string;
  /** 性格 */
  personality: string;
  /** 场景 */
  scenario: string;
  /** 开场白 */
  first_mes: string;
  /** 示例对话 */
  mes_example: string;
  /** 作者备注 */
  creator_notes: string;
  /** 系统提示 */
  system_prompt: string;
  /** 历史后指令 */
  post_history_instructions: string;
  /** 备选开场白 */
  alternate_greetings: string[];
  /** 群聊专用开场白 */
  group_only_greetings: string[];
  /** 标签 */
  tags: string[];
  /** 作者 */
  creator: string;
  /** 角色版本 */
  character_version: string;
  /** 扩展字段（原样保存，不执行） */
  extensions: Record<string, unknown>;
  /** 世界书（原样保存，P2 消费） */
  character_book: Record<string, unknown> | null;
}

/** 归一后的 V2 角色卡 */
export interface SillyTavernCard {
  /** 规范 */
  spec: 'chara_card_v2';
  /** 规范版本 */
  spec_version: '2.0';
  /** 卡数据 */
  data: SillyTavernCardData;
}

/** 解析结果 */
export interface ParsedCardFile {
  /** 归一卡 */
  card: SillyTavernCard;
  /** 容器类型 */
  container: PersonaCardContainer;
  /** 原始规范标识 */
  originalSpec: string;
  /** 原始字节 */
  originalBytes: Uint8Array;
  /** 原始文件名 */
  originalFileName: string;
}

/** 编译选项 */
export interface CardCompileOptions {
  /** 用户称呼（用于宏替换，缺省「用户」） */
  userName?: string;
}

/** 编译结果 */
export interface CardCompileResult {
  /** 人设配置补丁 */
  config: Partial<PersonaConfig>;
  /** 4 个人格文件 */
  files: PersonaFileSet;
  /** 编译警告 */
  warnings: string[];
}

/** PNG 签名 */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** 卡文本字段 */
const STRING_FIELDS = [
  'name',
  'description',
  'personality',
  'scenario',
  'first_mes',
  'mes_example',
  'creator_notes',
  'system_prompt',
  'post_history_instructions',
  'creator',
  'character_version',
] as const;

/** 安全字符串读取 */
function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 安全字符串数组读取 */
function strArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim());
}

/** 安全对象读取 */
function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * 归一角色卡对象（兼容 V1 平铺与 V2/V3 嵌套）
 * @param raw 原始对象
 * @returns 归一卡或 null
 */
export function normalizeCardObject(raw: unknown): SillyTavernCard | null {
  const root = record(raw);
  if (!root) {
    return null;
  }
  const source = record(root.data) ?? root;
  const data: SillyTavernCardData = {
    name: '',
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    creator_notes: '',
    system_prompt: '',
    post_history_instructions: '',
    alternate_greetings: [],
    group_only_greetings: [],
    tags: [],
    creator: '',
    character_version: '',
    extensions: {},
    character_book: null,
  };
  for (const field of STRING_FIELDS) {
    data[field] = str(source[field]);
  }
  // info V1 平铺字段兼容
  if (!data.name) data.name = str(source.char_name);
  if (!data.description) data.description = str(source.char_persona);
  if (!data.scenario) data.scenario = str(source.world_scenario);
  if (!data.first_mes) data.first_mes = str(source.char_greeting);
  if (!data.mes_example) data.mes_example = str(source.example_dialogue);
  data.name = data.name.trim();
  if (!data.name) {
    return null;
  }
  data.alternate_greetings = strArray(source.alternate_greetings);
  data.group_only_greetings = strArray(source.group_only_greetings);
  data.tags = strArray(source.tags);
  data.extensions = record(source.extensions) ?? {};
  data.character_book = record(source.character_book);
  return { spec: 'chara_card_v2', spec_version: '2.0', data };
}

/**
 * 从 JSON 文本解析角色卡
 * @param text JSON 文本
 * @returns 归一卡或 null
 */
export function cardFromJsonText(text: string): SillyTavernCard | null {
  try {
    return normalizeCardObject(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/**
 * 解码 base64 为 UTF-8 文本
 * @param text base64 文本
 * @returns UTF-8 文本；失败 null
 */
function decodeBase64Utf8(text: string): string | null {
  try {
    const buffer = Buffer.from(text, 'base64');
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  } catch {
    return null;
  }
}

/**
 * 读取 PNG 文本块
 * @param bytes PNG 字节
 * @returns keyword → text
 */
export function readPngTextChunks(bytes: Uint8Array): Record<string, string> | null {
  if (bytes.length < 8) {
    return null;
  }
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      return null;
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Record<string, string> = {};
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    const start = at + 8;
    if (start + length > bytes.length) {
      break;
    }
    if (type === 'tEXt' || type === 'iTXt') {
      const chunk = bytes.subarray(start, start + length);
      const zero = chunk.indexOf(0);
      if (zero > 0) {
        const keyword = String.fromCharCode(...chunk.subarray(0, zero));
        if (type === 'tEXt') {
          chunks[keyword] = new TextDecoder('latin1').decode(chunk.subarray(zero + 1));
        } else {
          // info iTXt：keyword \0 compressionFlag \0 compressionMethod \0 language \0 translated \0 text
          const rest = chunk.subarray(zero + 1);
          const flag = rest[0] ?? 0;
          const secondZero = rest.indexOf(0, 1);
          if (flag === 0 && secondZero >= 0) {
            const afterMethod = rest.subarray(secondZero + 1);
            const thirdZero = afterMethod.indexOf(0);
            if (thirdZero >= 0) {
              const afterLanguage = afterMethod.subarray(thirdZero + 1);
              const fourthZero = afterLanguage.indexOf(0);
              if (fourthZero >= 0) {
                chunks[keyword] = new TextDecoder('utf-8').decode(afterLanguage.subarray(fourthZero + 1));
              }
            }
          }
        }
      }
    }
    if (type === 'IEND') {
      break;
    }
    at = start + length + 4;
  }
  return chunks;
}

/**
 * 从 PNG 字节解析角色卡（优先 ccv3，其次 chara）
 * @param bytes PNG 字节
 * @returns 归一卡或 null
 */
export function cardFromPngBytes(bytes: Uint8Array): SillyTavernCard | null {
  const chunks = readPngTextChunks(bytes);
  if (!chunks) {
    return null;
  }
  for (const keyword of ['ccv3', 'chara']) {
    const encoded = chunks[keyword];
    if (!encoded) {
      continue;
    }
    const text = decodeBase64Utf8(encoded);
    if (!text) {
      continue;
    }
    const card = cardFromJsonText(text);
    if (card) {
      return card;
    }
  }
  return null;
}

/**
 * 解析角色卡文件（JSON 或 PNG）
 * @param fileName 文件名
 * @param bytes 字节
 * @returns 解析结果；非法时 null
 */
export function parseCardFile(fileName: string, bytes: Uint8Array): ParsedCardFile | null {
  const isPng = bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
  const card = isPng
    ? cardFromPngBytes(bytes)
    : cardFromJsonText(new TextDecoder('utf-8').decode(bytes));
  if (!card) {
    return null;
  }
  return {
    card,
    container: isPng ? 'png' : 'json',
    originalSpec: card.spec,
    originalBytes: bytes,
    originalFileName: fileName,
  };
}

/**
 * 展开 SillyTavern 宏
 * @param text 原始文本
 * @param options 角色名与用户称呼
 * @returns 展开后的文本
 */
export function expandCardMacros(
  text: string,
  options: { char: string; user: string },
): string {
  return text
    .replace(/\{\{\s*char\s*\}\}/gi, options.char)
    .replace(/\{\{\s*user\s*\}\}/gi, options.user)
    .replace(/<BOT>/gi, options.char)
    .replace(/<USER>/gi, options.user);
}

/**
 * 移除脚本与样式标签（保留其余文本）
 * @param text 原始文本
 * @returns 清理后的文本
 */
export function stripUnsafeMarkup(text: string): string {
  return text
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
}

/**
 * 拼接非空段落
 * @param title 段标题
 * @param body 段正文
 * @returns 段落文本
 */
function section(title: string, body: string): string {
  const text = body.trim();
  return text ? `## ${title}\n${text}` : '';
}

/**
 * 将角色卡编译为 4 个人格文件与配置补丁
 * @param card 归一卡
 * @param options 编译选项
 * @returns 编译结果
 */
export function compileCard(
  card: SillyTavernCard,
  options: CardCompileOptions = {},
): CardCompileResult {
  const data = card.data;
  const char = data.name;
  const user = options.userName?.trim() || '用户';
  const warnings: string[] = [];
  const expand = (text: string): string => stripUnsafeMarkup(expandCardMacros(text, { char, user }));

  const identityLines = [`# ${char}`];
  if (data.creator_notes.trim()) {
    identityLines.push('', expand(data.creator_notes));
  }
  if (data.creator.trim() || data.character_version.trim()) {
    const meta = [data.creator.trim() && `作者：${data.creator.trim()}`, data.character_version.trim() && `版本：${data.character_version.trim()}`]
      .filter(Boolean)
      .join(' · ');
    identityLines.push('', meta);
  }
  if (data.tags.length > 0) {
    identityLines.push('', `标签：${data.tags.join('、')}`);
  }

  const soulSections = [
    section('角色设定', expand(data.description)),
    section('性格', expand(data.personality)),
    section('场景', expand(data.scenario)),
    section('示例对话', expand(data.mes_example)),
  ].filter(Boolean);

  const agentSections = [
    section('系统提示', expand(data.system_prompt)),
    section('历史后指令', expand(data.post_history_instructions)),
  ].filter(Boolean);

  if (!data.description.trim() && !data.personality.trim()) {
    warnings.push('card-empty-description');
  }
  if (data.character_book) {
    warnings.push('card-world-book-stored');
  }
  if (Object.keys(data.extensions).length > 0) {
    warnings.push('card-extensions-stored-not-executed');
  }
  if (data.alternate_greetings.length > 0 || data.group_only_greetings.length > 0) {
    warnings.push('card-greetings-stored');
  }

  return {
    config: {
      version: 1,
      personality: 'default',
      delegationBias: 'gated',
      customIdentity: '',
      customPersona: '',
      agentName: '',
      userNickname: '',
      personalityNote: '',
    },
    files: {
      IDENTITY: `${identityLines.join('\n')}\n`,
      SOUL: soulSections.join('\n\n'),
      AGENTS: agentSections.join('\n\n'),
      USER: '',
    },
    warnings,
  };
}

/**
 * 生成角色卡摘要
 * @param card 归一卡
 * @param container 容器类型
 * @returns 摘要
 */
export function summarizeCard(
  card: SillyTavernCard,
  container: PersonaCardContainer,
): PersonaCardSummary {
  const book = card.data.character_book;
  const entries = book && Array.isArray(book.entries) ? book.entries : [];
  return {
    name: card.data.name,
    container,
    spec: card.spec,
    tags: card.data.tags,
    description: card.data.description,
    hasWorldBook: book !== null,
    worldBookEntries: entries.length,
    greetingCount:
      (card.data.first_mes.trim() ? 1 : 0) +
      card.data.alternate_greetings.length +
      card.data.group_only_greetings.length,
  };
}

/**
 * 导出归一卡 JSON 文本
 * @param card 归一卡
 * @returns JSON 文本
 */
export function cardToJsonText(card: SillyTavernCard): string {
  return `${JSON.stringify(card, null, 2)}\n`;
}

/**
 * 清理文件名
 * @param name 原始名称
 * @returns 安全文件名
 */
export function sanitizeCardFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return cleaned || 'persona-card';
}
