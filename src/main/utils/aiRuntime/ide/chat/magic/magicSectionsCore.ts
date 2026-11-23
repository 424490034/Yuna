/**
 * magicSectionsCore — magic 载荷的逐文件段落解析。
 *
 * 载荷每个文件一段：以 `# path` 开头，其后是用自然语言描述的改动。
 * 同一路径的多段按出现顺序合并，保证每个文件只编辑一次。
 */

import { MagicEditError } from './magicTypes';

/** 一个文件的段落（保持载荷顺序；同路径多段先不合并） */
export interface MagicRun {
  /** 文件路径 */
  path: string;
  /** 该段正文 */
  text: string;
}

/** 逐文件合并后的段落 */
export interface MagicSection {
  /** 文件路径 */
  path: string;
  /** 该文件全部改动正文 */
  change: string;
}

/** `# path` 行：井号后可含空格，路径非空 */
const PATH_HEADER = /^# +(\S.*?)\s*$/;

/** Markdown 代码围栏行 */
const FENCE = /^\s*```/;

/**
 * 把载荷切分为有序段落；`outside` 是首个 `# path` 之前的文本。
 * 代码围栏内的 `# ` 行视为代码，不作为下一文件头。
 */
export function splitMagicSections(input: string): { runs: MagicRun[]; outside: string } {
  const runs: MagicRun[] = [];
  let outside = '';
  let current: MagicRun | undefined;
  let fenced = false;
  for (const line of normalizeCrlf(input).split('\n')) {
    const header = fenced ? null : PATH_HEADER.exec(line);
    if (header) {
      current = { path: header[1], text: '' };
      runs.push(current);
      continue;
    }
    if (FENCE.test(line)) {
      fenced = !fenced;
    }
    if (current) {
      current.text += `${line}\n`;
    } else {
      outside += line;
    }
  }
  return { runs, outside };
}

/** 把 CRLF 归一为 LF（载荷来自模型，行尾可能混杂） */
function normalizeCrlf(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/** 载荷中已出现过的路径（去重保序；容忍仍在流式输出的残缺载荷） */
export function magicEditPaths(input: string): string[] {
  return [...new Set(splitMagicSections(input).runs.map((run) => run.path))];
}

/**
 * 解析 magic 载荷为逐文件改动：
 * - 无任何段落、首个 `# path` 之前有正文、或某段无改动时明确报错；
 * - 同一路径的多段正文按顺序合并。
 */
export function parseMagicInput(input: string): MagicSection[] {
  const { runs, outside } = splitMagicSections(input);
  if (runs.length === 0) {
    throw new MagicEditError('Give one `# path` line followed by its changes per file.');
  }
  if (outside.trim() !== '') {
    throw new MagicEditError(
      'Every change belongs to a file: put it under that file\'s `# path` line.',
    );
  }
  const bodies = new Map<string, string[]>();
  for (const { path, text } of runs) {
    const body = bodies.get(path) ?? [];
    bodies.set(path, body);
    body.push(text.trim());
  }
  const sections: MagicSection[] = [];
  for (const [path, body] of bodies) {
    const change = body.filter(Boolean).join('\n\n');
    if (change === '') {
      throw new MagicEditError(`No change is described for ${path}.`);
    }
    sections.push({ path, change });
  }
  return sections;
}
