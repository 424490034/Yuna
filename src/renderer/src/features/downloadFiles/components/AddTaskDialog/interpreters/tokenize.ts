/**
 * 按 Bash 词法切分命令
 * 不执行任何 shell 表达式，遇到危险片段返回 null
 * @param input 命令文本
 * @returns 参数列表
 */
export const tokenize = (input: string): string[] | null => {
  const tokens: string[] = [];
  let word = '';
  let active = false;
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quote === "'") {
      if (char === "'") {
        quote = null;
      } else {
        word += char;
      }
      continue;
    }
    if (char === '\\') {
      const next = input[index + 1];
      if (next === undefined) {
        return null;
      }
      index += 1;
      if (next === '\n') {
        continue;
      }
      if (quote === '"' && !['$', '`', '"', '\\'].includes(next)) {
        word += '\\';
      }
      word += next;
      active = true;
      continue;
    }
    if (char === '$' || char === '`') {
      return null;
    }
    if (quote === '"') {
      if (char === '"') {
        quote = null;
      } else {
        word += char;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      active = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (active) {
        tokens.push(word);
      }
      word = '';
      active = false;
      continue;
    }
    if (/[;&|<>()^]/.test(char)) {
      return null;
    }
    word += char;
    active = true;
  }
  if (quote) {
    return null;
  }
  if (active) {
    tokens.push(word);
  }
  return tokens;
};
