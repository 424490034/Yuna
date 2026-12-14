/**
 * ideRoleModels — 辅助角色模型解析（model-roles 的角色分模型思想，单模型场景零破坏）：
 * 标题/记忆/摘要等边角 LLM 任务可单独指定模型条目；未配置时回退主对话模型解析链
 * （resolveIdeModelRuntimeConfig 的 显式 id → defaultModel → 首条目 语义自带兜底）。
 */

/** 辅助角色 → 模型条目 id 配置（渲染层设置页写入 settings:roleModels 域） */
export interface IdeAuxiliaryRoleModels {
  /** 线程标题生成 */
  title?: string;
  /** 记忆抽取与相关性精选 */
  memory?: string;
  /** compact / L2 历史摘要 */
  summary?: string;
  /** 朗读口语化改写（/speak 与消息朗读；未配置回退 summary 与默认模型） */
  speech?: string;
  /** 智能 commit 信息生成 */
  commit?: string;
  /** 旁路审阅 advisor（第二模型逐轮审阅主模型动作，产出分级旁注） */
  advisor?: string;
  /** 续跑判定 judge（单轮 yes/no 分类「声称要做却停住」的意外停，决定是否自动续跑） */
  judge?: string;
  /** 视觉兜底（纯文本主模型遇图片轮时，本轮临时切换到该多模态模型；下轮无图自动回归主模型） */
  vision?: string;
  /** 市场技能内容翻译 */
  translate?: string;
  /** 文档格式清洗（转换前/后仅规范格式，不改写正文） */
  formatClean?: string;
  /** 文档内容美化（转换前把正文重构为目标格式友好的大纲；未配置回退 formatClean 与默认模型） */
  formatBeautify?: string;
  /** 计划模式角色（进入 plan 切换，退出恢复；未配置回落会话模型） */
  plan?: string;
  /** 慢速高质量角色（子代理 @slow：reviewer/security-reviewer） */
  slow?: string;
  /** 快速轻量角色（子代理 @smol：scout/探索） */
  smol?: string;
  /** 实现档（prewalk 判定为实现后，下一轮切换到该角色模型） */
  implement?: string;
  /** 外部 dsh 插件对话专用模型（投影 cordis agentDefaultModel 缺省；未配置跟随 IDE 默认账号） */
  plugin?: string;
}

/** 辅助角色枚举（keyof 收敛，防拼写漂移） */
export type IdeAuxiliaryRole = keyof IdeAuxiliaryRoleModels;

/** 合法角色键集合（归一化白名单数据源） */
const AUXILIARY_ROLES: readonly IdeAuxiliaryRole[] = [
  'title',
  'memory',
  'summary',
  'speech',
  'commit',
  'advisor',
  'judge',
  'vision',
  'translate',
  'formatClean',
  'formatBeautify',
  'plan',
  'slow',
  'smol',
  'implement',
  'plugin',
];

/**
 * 从设置快照解析角色对应的模型条目 id：
 * 显式配置（trim 后非空）优先返回；未配置返回 undefined，
 * 消费点直接透传给 resolveIdeModelRuntimeConfig 即保持既有解析链兜底（主模型语义）。
 */
export function resolveIdeRoleModelId(
  snapshot: { roleModels?: IdeAuxiliaryRoleModels } | undefined,
  role: IdeAuxiliaryRole,
): string | undefined {
  const explicit = snapshot?.roleModels?.[role]?.trim();
  return explicit || undefined;
}

/**
 * 归一化渲染层写入的 roleModels 域：剥空白、丢弃非法角色键与非字符串值
 * （settings:get 回显与消费点读取共用，坏数据不进入解析链）。
 */
export function normalizeRoleModels(raw: unknown): IdeAuxiliaryRoleModels {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const input = raw as Record<string, unknown>;
  const out: IdeAuxiliaryRoleModels = {};
  for (const role of AUXILIARY_ROLES) {
    const value = input[role];
    if (typeof value === 'string' && value.trim()) {
      out[role] = value.trim();
    }
  }
  return out;
}
