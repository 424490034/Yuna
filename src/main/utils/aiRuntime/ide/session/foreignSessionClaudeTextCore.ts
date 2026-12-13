/**
 * Claude 转录文本识别核心
 *
 * 口径：
 * - 识别 `!` 命令会话记录（命令与其输出分开记录），供导入还原为 bash 卡；
 * - 识别外部工具自行注入到用户轮的上下文标签（提醒/通知/命令包装），不当作真人提问导入；
 * - 带参数的斜杠命令还原为用户键入的 `/名称 参数` 文本。
 */

/** `!` 命令片段：命令本体或输出 */
export type ClaudeBashModePart = { command: string } | { output: string };

/** 外部工具包在用户轮上的上下文标签清单 */
const HARNESS_TAGS: Readonly<Record<string, true>> = {
  'system-reminder': true,
  'command-name': true,
  'command-message': true,
  'command-args': true,
  'local-command-stdout': true,
  'local-command-stderr': true,
  'local-command-caveat': true,
  'task-notification': true,
  'user-prompt-submit-hook': true,
  ide_opened_file: true,
  ide_selection: true,
};

/** 起始标签匹配 */
const OPENING_TAG = /^<([\w-]+)>/;

/** 斜杠命令名与参数提取 */
const COMMAND_NAME = /<command-name>([^<]*)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;

/**
 * 解析 `!` 命令记录
 *
 * @param text 用户记录文本
 * @returns 命令本体或输出；非 `!` 命令返回 undefined
 */
export function claudeBashModePart(text: string): ClaudeBashModePart | undefined {
  if (!text.trimStart().startsWith('<bash-')) {
    return undefined;
  }
  const command = /^\s*<bash-input>([\s\S]*)<\/bash-input>\s*$/.exec(text);
  if (command) {
    return { command: command[1] ?? '' };
  }
  const streams = /^\s*<bash-stdout>([\s\S]*?)<\/bash-stdout>(?:\s*<bash-stderr>([\s\S]*)<\/bash-stderr>)?\s*$/.exec(text);
  if (streams) {
    const stdout = streams[1] ?? '';
    const stderr = streams[2] ?? '';
    const separator = stdout && stderr && !stdout.endsWith('\n') && !stderr.startsWith('\n') ? '\n' : '';
    return { output: stdout + separator + stderr };
  }
  const stderrOnly = /^\s*<bash-stderr>([\s\S]*)<\/bash-stderr>\s*$/.exec(text);
  return stderrOnly ? { output: stderrOnly[1] ?? '' } : undefined;
}

/**
 * 判定文本是否只由外部工具注入的标签块构成
 *
 * @param text 待判定文本
 * @returns 仅含注入标签时为 true
 */
export function isHarnessText(text: string): boolean {
  let rest = text.trim();
  if (!rest) {
    return false;
  }
  while (rest) {
    const tag = OPENING_TAG.exec(rest)?.[1];
    if (!tag || !HARNESS_TAGS[tag]) {
      return false;
    }
    const close = `</${tag}>`;
    const end = rest.indexOf(close);
    if (end < 0) {
      return false;
    }
    rest = rest.slice(end + close.length).trimStart();
  }
  return true;
}

/**
 * 把用户记录文本还原为导入展示文本
 *
 * @param text 用户记录文本
 * @returns 真人文本；注入上下文（非斜杠命令）返回 undefined
 */
export function claudeUserText(text: string): string | undefined {
  if (!isHarnessText(text)) {
    return text;
  }
  const name = COMMAND_NAME.exec(text)?.[1]?.trim();
  const args = COMMAND_ARGS.exec(text)?.[1]?.trim();
  if (!name || !args) {
    return undefined;
  }
  return `${name.startsWith('/') ? name : `/${name}`} ${args}`;
}
