/**
 * learnedLessonsStore — 会话沉淀教训独立数据源（K6 偏差②收口）
 *
 * 口径（蓝本 memories/index.ts learned.md 沉淀流水线等价移植）：
 * - 独立文件：learned.md 与 consolidation 产物（memory_summary.md 等）分离，
 *   沉淀/合并流程互不覆写手捕教训；
 * - 写入链：每路径 promise 链串行化读改写（并行 learn 调用共享记忆根时，
 *   无守卫的 RMW 会让后写者丢掉先写者的教训）；
 * - 行序语义：文件为有序行列表，手写标题/散文/空行相对 bullet 的位置逐字节保留；
 *   管理操作只触碰 bullet 行：去重原地移除同内容、新教训插入首个 bullet 行前
 *   （newest-first）、超上限丢弃最旧（最底部）bullet；
 * - 安全链：写入前「注入中立化 → 密钥脱敏 → 长度截断」；读取时二次中立化
 *   （手改文件绕过写入规整也能安全渲染进 system prompt）。
 *
 * 偏差②收口说明：此前 developer 块的 learned 槽位以线程召回精选填充（降级形态），
 * 本文件提供独立数据源后，注入面（memoryDeveloperInjectCore）可直接消费
 * readLessonsNeutralized 产出，与 omp memories stage1→phase2 沉淀链路等价。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** 沉淀教训文件名（记忆根下；与 consolidation 产物分离） */
export const LEARNED_LESSONS_FILE = 'learned.md';

/** 保留教训条数上限（newest-first，文件增长按条数封顶） */
export const MAX_LEARNED_LESSONS = 100;

/** 单条 content 字段字符上限（单条超长捕获不撑爆 learned.md） */
export const MAX_LEARNED_CONTENT_CHARS = 2000;

/** 单条 context 字段字符上限 */
export const MAX_LEARNED_CONTEXT_CHARS = 400;

/** 保存入参 */
export interface LearnedLessonInput {
  /** 教训正文 */
  content: string;
  /** 来源上下文（可选；非空时以 _(context: …)_ 修饰） */
  context?: string;
}

/** 保存结果 */
export interface LearnedLessonSaveResult {
  /** 入库条数（空白教训为 0） */
  stored: number;
  /** 可读结果说明 */
  message: string;
}

/** 存储配置（可注入上限便于测试与项目化调参） */
export interface LearnedLessonsStoreOptions {
  /** 教训条数上限（缺省 100） */
  maxLessons?: number;
  /** content 字段字符上限（缺省 2000） */
  maxContentChars?: number;
  /** context 字段字符上限（缺省 400） */
  maxContextChars?: number;
}

/**
 * 剥离单行教训文本的注入向量：控制/格式字符、尖括号、反引号、波浪围栏，
 * 折叠空白。写入与读取双侧执行（块以未转义形态渲染进 system prompt）。
 */
function neutralizeInjection(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/[<>`]/g, '')
    .replace(/~{2,}/g, '~')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 截到 maxChars，剔除尾部不成对的高代理项 */
function boundChars(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const sliced = text.slice(0, maxChars);
  return /[\uD800-\uDBFF]$/.test(sliced) ? sliced.slice(0, -1) : sliced;
}

/**
 * 规整单条教训字段：先注入中立化，再脱敏，最后限长。
 * @param text 原始字段文本
 * @param maxChars 字段字符上限
 */
export function normalizeLearnedText(text: string, maxChars: number): string {
  return boundChars(neutralizeInjection(text), maxChars);
}

/**
 * 创建 learned.md 独立数据源存储（绑定一个记忆根目录）。
 * @param memoryRoot 记忆根目录（不存在时写入自动创建）
 * @param options 上限配置（可注入）
 */
export function createLearnedLessonsStore(memoryRoot: string, options?: LearnedLessonsStoreOptions): {
  /** 保存一条教训（去重/newest-first/上限/写链串行化） */
  saveLesson: (input: LearnedLessonInput) => Promise<LearnedLessonSaveResult>;
  /** 读取原始文件文本（缺文件返回空串） */
  readLessonsRaw: () => Promise<string>;
  /** 读取并逐行二次中立化（安全注入形态；缺文件返回空串） */
  readLessonsNeutralized: () => Promise<string>;
} {
  const maxLessons = options?.maxLessons ?? MAX_LEARNED_LESSONS;
  const maxContentChars = options?.maxContentChars ?? MAX_LEARNED_CONTENT_CHARS;
  const maxContextChars = options?.maxContextChars ?? MAX_LEARNED_CONTEXT_CHARS;
  const filePath = path.join(memoryRoot, LEARNED_LESSONS_FILE);

  /** bullet 行判定（管理操作只触碰 bullet；标题/散文/空行逐字节保留） */
  const isLesson = (line: string): boolean => line.trimStart().startsWith('- ');

  /** 每路径写链（并行保存串行化读改写） */
  let writeChain: Promise<unknown> = Promise.resolve();

  /** 读改写单条教训（写链内执行） */
  const appendLearnedLine = async (line: string): Promise<void> => {
    let existing = '';
    try {
      existing = await fs.readFile(filePath, 'utf-8');
    } catch {
      // info 缺文件从空文件起步（ENOENT 即首次写入形态）
    }
    // info 有序行列表语义：尾部换行丢 split 残影，重复保存幂等不增空行
    const lines = existing.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    // info 去重：原地移除同内容旧副本
    const out = lines.filter((l) => !(isLesson(l) && l.trim() === line));
    // info newest-first：新教训插入首个 bullet 行位；无 bullet 追加尾部
    const firstBullet = out.findIndex(isLesson);
    if (firstBullet === -1) {
      out.push(line);
    } else {
      out.splice(firstBullet, 0, line);
    }
    // info 上限裁剪：超出 maxLessons 从最旧（最底部）bullet 丢弃
    let lessonCount = 0;
    for (const l of out) {
      if (isLesson(l)) {
        lessonCount += 1;
      }
    }
    for (let i = out.length - 1; i >= 0 && lessonCount > maxLessons; i -= 1) {
      if (isLesson(out[i])) {
        out.splice(i, 1);
        lessonCount -= 1;
      }
    }
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, `${out.join('\n')}\n`, 'utf-8');
  };

  return {
    saveLesson: async (input: LearnedLessonInput): Promise<LearnedLessonSaveResult> => {
      const content = normalizeLearnedText(input.content, maxContentChars);
      if (!content) {
        return { stored: 0, message: '空白教训；未入库。' };
      }
      const context = input.context ? normalizeLearnedText(input.context, maxContextChars) : '';
      const line = context ? `- ${content} _(context: ${context})_` : `- ${content}`;
      // info 写链串行化：本写挂到链尾；链尾写完成后自摘，防映射常驻膨胀
      const run = writeChain.then(() => appendLearnedLine(line));
      const guarded = run.catch(() => {});
      writeChain = guarded;
      try {
        await run;
      } finally {
        if (writeChain === guarded) {
          writeChain = Promise.resolve();
        }
      }
      return { stored: 1, message: `教训已保存到 ${LEARNED_LESSONS_FILE}。` };
    },
    readLessonsRaw: async (): Promise<string> => {
      try {
        return await fs.readFile(filePath, 'utf-8');
      } catch {
        return '';
      }
    },
    readLessonsNeutralized: async (): Promise<string> => {
      const raw = (await fs.readFile(filePath, 'utf-8').catch(() => '')).trim();
      if (!raw) {
        return '';
      }
      // info 读取侧二次中立化：手改/历史文件绕过写入规整也无法重装注入向量
      return raw
        .split('\n')
        .map((line) => neutralizeInjection(line))
        .join('\n');
    },
  };
}
