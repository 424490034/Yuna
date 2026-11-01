/**
 * fuzzyEditMessages — 模糊编辑的结构化错误话术
 * 未命中（closest 首差异预览）、多命中（档位 + 补充上下文指引）、
 * 多处精确命中（行号预览）三类报错文案的纯构建逻辑。
 */

import { FUZZY_STAGE_LABEL } from './editIntegration';
import type { FuzzyClosestInfo } from './editIntegration';
import type { FuzzyStage } from './fuzzyMatch';

/** 多处精确命中预览的最大展示处数 */
const OCCURRENCE_PREVIEW_MAX = 5;
/** 多处精确命中的上下文半径（命中行前后各 N 行） */
const OCCURRENCE_PREVIEW_RADIUS = 5;
/** 预览单行截断字符数 */
const OCCURRENCE_PREVIEW_LINE_CHARS = 80;
/** closest 差异对展示的单行截断字符数 */
const CLOSEST_LINE_PREVIEW_CHARS = 200;

/** 相似度百分比展示形态（整数百分比） */
function percentText(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

/** 用于首差异对比较的行形态（去首尾空白；仅展示判定用） */
function previewComparable(line: string): string {
  return line.replace(/\r$/, '').trim();
}

/** 截断展示行（防止单行超长撑爆报错话术） */
function previewLine(line: string): string {
  const text = line.replace(/\r$/, '');
  return text.length > CLOSEST_LINE_PREVIEW_CHARS
    ? `${text.slice(0, CLOSEST_LINE_PREVIEW_CHARS)}…`
    : text;
}

/**
 * 构建未命中错误话术（结构化格式）：
 * 有 closest 时给「相似度% + 行号 + 首差异 -/+ 对 + 指引」，
 * 无 closest（模式超限/文件过短）时保留 old_string 预览与 CRLF 提示。
 */
export function buildFuzzyNotFoundMessage(input: {
  path: string;
  fileText: string;
  oldString: string;
  closest?: FuzzyClosestInfo;
}): string {
  const crlfHint = input.fileText.includes('\r\n')
    ? ' (hint: the file uses CRLF line endings)'
    : '';
  const header = `error: old_string not found in ${input.path}${crlfHint}`;
  if (!input.closest) {
    const preview =
      input.oldString.length > 200
        ? `${input.oldString.slice(0, 200)}…`
        : input.oldString;
    return `${header}\nold_string preview:\n${preview}\nhint: read_file the file and copy the exact current text.`;
  }
  // info 首差异对：pattern 行与 closest 窗口行逐行比较，取首个不一致行展示 -/+ 对
  const patternLines = input.oldString.replace(/\r\n/g, '\n').split('\n');
  const fileLines = input.fileText.split('\n');
  const windowLines = fileLines.slice(
    input.closest.startLine - 1,
    input.closest.startLine - 1 + patternLines.length,
  );
  let diffIndex = 0;
  while (
    diffIndex < patternLines.length &&
    previewComparable(patternLines[diffIndex] ?? '') ===
      previewComparable(windowLines[diffIndex] ?? '')
  ) {
    diffIndex += 1;
  }
  const patternLine = previewLine(patternLines[diffIndex] ?? '');
  const fileLine = previewLine(windowLines[diffIndex] ?? '');
  return (
    `${header}\n` +
    `closest match (${percentText(input.closest.confidence)} similar) at line ${input.closest.startLine}:\n` +
    `  - ${patternLine}\n` +
    `  + ${fileLine}\n` +
    `hint: the closest match is below the similarity threshold; read_file that region and copy the exact current text.`
  );
}

/**
 * 构建多命中歧义错误话术（档位 + 补充上下文指引）。
 * @param input path / 最优置信度 / 命中档位 / 过阈候选数
 */
export function buildFuzzyAmbiguousMessage(input: {
  path: string;
  confidence: number;
  stage: FuzzyStage;
  candidates: number;
}): string {
  return (
    `error: found ${input.candidates} high-confidence fuzzy matches in ${input.path} ` +
    `(best ${percentText(input.confidence)} similar, ${FUZZY_STAGE_LABEL[input.stage]}). ` +
    `Provide more context to make it unique, or read_file the region first.`
  );
}

/**
 * 多处精确命中错误话术（行号预览）：
 * 前 5 处各附 ±5 行行号预览（单行截 80 字符），末尾给去歧义指引。
 */
export function formatOccurrenceErrorMessage(input: {
  path: string;
  fileText: string;
  matchedOld: string;
  occurrences: number;
}): string {
  const { path, fileText, matchedOld, occurrences } = input;
  const shown = Math.min(occurrences, OCCURRENCE_PREVIEW_MAX);
  // info 收集前 shown 处命中偏移（occurrences 与实际不符时按实际提前终止）
  const positions: number[] = [];
  let cursor = 0;
  while (positions.length < shown) {
    const index = fileText.indexOf(matchedOld, cursor);
    if (index < 0) break;
    positions.push(index);
    cursor = index + matchedOld.length;
  }
  const fileLines = fileText.split('\n');
  const spanLines = matchedOld.split('\n').length;
  const blocks = positions.map((index) => {
    // info 命中起始行（1 起）：由偏移前缀的换行数换算
    const lineNo = fileText.slice(0, index).split('\n').length;
    const from = Math.max(1, lineNo - OCCURRENCE_PREVIEW_RADIUS);
    const to = Math.min(fileLines.length, lineNo + spanLines - 1 + OCCURRENCE_PREVIEW_RADIUS);
    const previewLines: string[] = [];
    for (let n = from; n <= to; n += 1) {
      const raw = (fileLines[n - 1] ?? '').replace(/\r$/, '');
      previewLines.push(`${n} | ${raw.slice(0, OCCURRENCE_PREVIEW_LINE_CHARS)}`);
    }
    return previewLines.join('\n');
  });
  return (
    `error: old_string appears ${occurrences} times in ${path} ` +
    `(showing first ${positions.length} of ${occurrences}):\n\n` +
    `${blocks.join('\n\n')}\n\n` +
    `Add more context lines to make it unique or set replace_all=true.`
  );
}
