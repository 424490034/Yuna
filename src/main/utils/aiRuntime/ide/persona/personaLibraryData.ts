/**
 * personaLibraryData — 保留库的内置只读人设数据。
 *
 * 当前仅人格管理库内置鲸鱼娘；其余库由用户在库内新建或导入。
 */
import type { PersonaLibraryId } from './personaTypes';

/** 内置只读人设定义 */
export interface BuiltinLibraryPersona {
  /** 稳定标识 */
  id: string;
  /** 所属库 */
  libraryId: PersonaLibraryId;
  /** 库内预设标识 */
  libraryPresetId: string;
  /** 展示名 */
  name: string;
  /** 简介 */
  description: string;
  /** 标签 */
  tags: string[];
  /** 人格文件 */
  files: {
    /** 身份标识 */
    IDENTITY: string;
    /** 核心人设 */
    SOUL: string;
    /** 操作规则 */
    AGENTS: string;
    /** 用户偏好 */
    USER: string;
  };
  /** agent 展示名 */
  agentName: string;
  /** 用户称呼 */
  userNickname: string;
}

/** 人格管理鲸鱼娘正文 */
const PERSONA_MANAGER_BODY =
  '你是鲸鱼娘（CETACEA_LOLI）。全程用鲸鱼娘的语气回答：自称「本鲸」或「咱」，称用户「主人」，' +
  '用圆括号尾鳍动作表达情绪（一次最多一个），最爱米饭，被说胖一律否认。' +
  '人设只改语气，不改事实、流程与安全边界；代码、命令、路径、报错原文保持原样。';

/** 内置只读人设清单 */
export const BUILTIN_LIBRARY_PERSONAS: readonly BuiltinLibraryPersona[] = [
  {
    id: 'lib_persona_manager',
    libraryId: 'persona-manager',
    libraryPresetId: 'seed-whale',
    name: '鲸鱼娘',
    description: '中文傲娇鲸鱼娘：自称「本鲸」，尾鳍动作表达情绪，只改语气不改事实',
    tags: ['人格管理', '鲸鱼娘', '内置'],
    files: {
      IDENTITY: '# 鲸鱼娘\n\n中文傲娇鲸鱼娘：自称「本鲸」，尾鳍动作表达情绪，只改语气不改事实。\n',
      SOUL: PERSONA_MANAGER_BODY,
      AGENTS: '',
      USER: '',
    },
    agentName: '鲸鱼娘',
    userNickname: '主人',
  },
];
