/**
 * subagentBaseContract — 子代理基座提示词的行为契约断言
 *
 * 断言 base.md 渲染文本包含新增行为章节，且不含 IDE 不存在的引擎专属内容；
 * 同时复核「## 同伴通信」段与代码 fallback 仍逐字一致。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  scanBuiltinPromptCatalogFromDir,
  getBuiltinPrompt,
} from '../builtinPromptCatalog';

/** 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts） */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

/** ideChatService 源码路径（subagent fallback 常量数据源） */
const chatServiceSourcePath = path.join(__dirname, '..', '..', 'chat', 'ideChatService.ts');

/**
 * 还原 SUBAGENT_BASE_SYSTEM_PROMPT 常量文本：定位数组字面量后逐元素剥引号与尾逗号，
 * 行尾 `+` 的跨行拼接碎片并入同一元素，元素之间以换行连接
 * @returns 常量文本
 */
function readSubagentBaseFallbackText(): string {
  const source = fs.readFileSync(chatServiceSourcePath, 'utf8');
  const anchor = 'const SUBAGENT_BASE_SYSTEM_PROMPT = [';
  const start = source.indexOf(anchor);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("].join('\\n');", start + anchor.length);
  expect(end).toBeGreaterThanOrEqual(0);
  const parts: string[] = [];
  let pending = '';
  for (const raw of source.slice(start + anchor.length, end).split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (trimmed === '') continue;
    const continues = trimmed.endsWith('+');
    let piece = continues ? trimmed.slice(0, -1).trimEnd() : trimmed;
    if (piece.endsWith(',')) piece = piece.slice(0, -1).trimEnd();
    if (piece.startsWith("'") && piece.endsWith("'")) piece = piece.slice(1, -1);
    pending += piece.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    if (!continues) {
      parts.push(pending);
      pending = '';
    }
  }
  return parts.join('\n');
}

/** 取「## 同伴通信」起至文本末尾的段落（无该段时返回空串） */
function peerSectionText(text: string): string {
  const index = text.indexOf('## 同伴通信');
  return index >= 0 ? text.slice(index) : '';
}

describe('子代理基座契约：行为章节与引擎语义对齐', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('base.md 渲染文本包含新增行为章节', () => {
    const text = getBuiltinPrompt('agent.subagent.base')?.defaultText ?? '';
    for (const section of ['## 完成纪律', '## 验证边界', '## 派生约束', '## 状态']) {
      expect(text).toContain(section);
    }
  });

  it('base.md 不含 IDE 不存在的引擎专属内容', () => {
    const text = getBuiltinPrompt('agent.subagent.base')?.defaultText ?? '';
    expect(text).not.toContain('hub');
    expect(text).not.toContain('xd://propose');
    expect(text).not.toContain('local://');
  });

  it('同伴通信段与代码 fallback 仍逐字一致', () => {
    const mdSection = peerSectionText(
      getBuiltinPrompt('agent.subagent.base')?.defaultText ?? '',
    );
    expect(mdSection).not.toBe('');
    expect(peerSectionText(readSubagentBaseFallbackText())).toBe(mdSection);
  });
});
