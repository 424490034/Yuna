/**
 * runtimeBaseline — 提示词目录化零漂移基线测试
 *
 * 零漂移等价断言：装配点产出 = catalogPromptText(key, FALLBACK 常量)，
 * FALLBACK 常量保持不变 ⇒ 产出不变。本套件两层：
 * 1. 内置注册工具 description 快照（迁移全程不得变化）
 * 2. 目录 defaultText 与代码 fallback 常量逐字节一致（迁移后逐 key 断言）
 */
import {
  scanBuiltinPromptCatalogFromDir,
  getBuiltinPrompt,
} from '../builtinPromptCatalog';
import * as path from 'node:path';
import * as fs from 'node:fs';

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

/** 内置工具工厂清单（与 builtins/index.ts 注册顺序一致）；__tests__ 向上 5 级到 utils，再进 aiRuntime/core */
import { createWebSearchToolEntry, createWebFetchToolEntry } from '../../../core/tools/builtins/WebSearchTool';
import { createKbListToolEntry, createKbTreeToolEntry } from '../../../core/tools/builtins/KnowledgeListTool';
import { createAskUserQuestionToolEntry } from '../../../core/tools/builtins/AskUserQuestionTool';
import { createMemorySaveToolEntry } from '../../../core/tools/builtins/MemorySaveTool';
import { createMemorySearchToolEntry } from '../../../core/tools/builtins/MemorySearchTool';
import { createMemoryListToolEntry } from '../../../core/tools/builtins/MemoryListTool';
import { createMemoryDeleteToolEntry } from '../../../core/tools/builtins/MemoryDeleteTool';
import { createKbSearchToolEntry, createKbGrepToolEntry } from '../../../core/tools/builtins/KnowledgeSearchTool';
import { createKbReadToolEntry } from '../../../core/tools/builtins/KnowledgeReadTool';
import { createKbManageToolEntry } from '../../../core/tools/builtins/KnowledgeManageTool';
import { createGenerateImageToolEntry } from '../../../core/tools/builtins/PaintingTool';
import { createReadFileToolEntry } from '../../../core/tools/builtins/ReadFileTool';

describe('runtimeBaseline 工具 description 快照', () => {
  const entries: { name: string; description: string }[] = [];

  beforeAll(() => {
    const factories = [
      createWebSearchToolEntry,
      createWebFetchToolEntry,
      createKbListToolEntry,
      createAskUserQuestionToolEntry,
      createMemorySaveToolEntry,
      createMemorySearchToolEntry,
      createMemoryListToolEntry,
      createMemoryDeleteToolEntry,
      createKbSearchToolEntry,
      createKbGrepToolEntry,
      createKbReadToolEntry,
      createKbManageToolEntry,
      createKbTreeToolEntry,
      createGenerateImageToolEntry,
      createReadFileToolEntry,
    ];
    for (const factory of factories) {
      const entry = factory() as {
        name?: string;
        description?: string;
        tool?: { description?: string };
      };
      // info 工具名取 ToolEntry.name（aiTool() 返回值不含 name 字段，早前误取 tool.name
      // 导致快照整列unknown、名称基线形同虚设）；description 取 aiTool 内实际发给模型的值
      entries.push({
        name: String(entry.name ?? ''),
        description: String(entry.tool?.description ?? entry.description ?? ''),
      });
    }
  });

  it('内置工具数量与快照稳定', () => {
    expect(entries.length).toBeGreaterThanOrEqual(14);
    expect(entries.map((e) => e.name)).toMatchSnapshot();
    expect(entries.map((e) => e.description)).toMatchSnapshot();
  });

  it('工具名非空且唯一（快照名称列退化为 unknown 时无声通过，此处显式兜底）', () => {
    const names = entries.map((e) => e.name);
    expect(names.every((name) => name.length > 0)).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    expect(names.some((name) => name === 'unknown')).toBe(false);
  });

  it('知识库只读工具名称已固化（IDE 直挂工具集依赖这些名字）', () => {
    expect(entries.map((e) => e.name)).toEqual(
      expect.arrayContaining([
        'kb__list',
        'kb__tree',
        'kb__search',
        'kb__grep',
        'kb__read',
      ]),
    );
  });
});

/** ideChatService 源码路径（subagent fallback 常量数据源；该模块重依赖链不可在 jest 直接加载，走源码契约） */
const chatServiceSourcePath = path.join(__dirname, '..', '..', 'chat', 'ideChatService.ts');

/**
 * 还原 SUBAGENT_BASE_SYSTEM_PROMPT 常量文本：定位数组字面量后逐元素剥引号与尾逗号，
 * 行尾 `+` 的跨行拼接碎片并入同一元素（不额外换行），元素之间以换行连接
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
    // info 行尾 `+` 表示同一数组元素跨行拼接（碎片并入 pending 后不换行）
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

describe('runtimeBaseline 目录与代码 fallback 一致性', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('第一期 8 个存量 key 的目录默认文本存在（creator 旧键重复副本已删除）', () => {
    const phase1Keys = [
      'agent.system.core',
      'agent.mode.plan',
      'agent.mode.ask',
      'agent.mode.debug',
      'agent.subagent.base',
      'agent.memory.guide',
      'agent.plan.executeHeader',
      'agent.delivery.notice',
    ];
    for (const key of phase1Keys) {
      expect(getBuiltinPrompt(key)).not.toBeNull();
    }
  });

  it('agent.subagent.base 同伴通信段：base.md 正文与代码 fallback 逐字一致', () => {
    // info 目录正文（base.md）取同伴通信段
    const mdSection = peerSectionText(getBuiltinPrompt('agent.subagent.base')?.defaultText ?? '');
    expect(mdSection).not.toBe('');
    // info 代码 fallback 取同一段逐字比对（两处文案漂移即失败）
    expect(peerSectionText(readSubagentBaseFallbackText())).toBe(mdSection);
  });

  it('单一权威执行纪律提示词 key 存在（agent.system.core）', () => {
    expect(getBuiltinPrompt('agent.system.core')).not.toBeNull();
  });

  it('旁路审阅 advisor 提示词 key 存在（agent.advisor.system）', () => {
    expect(getBuiltinPrompt('agent.advisor.system')).not.toBeNull();
  });

  it('第二期 Phase2 全量 key 存在（runtime/team/tool/行为档位）', () => {
    const phase2Keys = [
      // runtime.* 运行时模板（7）
      'runtime.historySummary.system',
      'runtime.historySummary.merge',
      'runtime.memoryExtract.system',
      'runtime.agentDistill.system',
      'runtime.continueNudge',
      'runtime.readonlySubagent.system',
      'runtime.execSubagent.system',
      // team.* 团队编排（3）
      'team.expert.systemFrame',
      'team.reviewer.system',
      'team.lead.finale',
      // tool.* 工具 description（14，readFile/generateImage 因分层边界跳过）
      'tool.webSearch',
      'tool.webFetch',
      'tool.kbList',
      'tool.kbSearch',
      'tool.kbGrep',
      'tool.kbRead',
      'tool.kbManage',
      'tool.memorySave',
      'tool.memorySearch',
      'tool.memoryList',
      'tool.memoryDelete',
      'tool.askUserQuestion',
      'tool.memoryRead',
      'tool.listDir',
      // persona / delegation 行为档位（default/gated 零注入不建资产）
      'persona.friendly',
      'persona.pragmatic',
      'delegation.eager',
      'delegation.balanced',
      'delegation.restrained',
      // memory 空态引导 + subagent.creator 迁移
      'agent.memory.guideEmpty',
      'agent.subagent.creator',
    ];
    for (const key of phase2Keys) {
      expect(getBuiltinPrompt(key)).not.toBeNull();
    }
  });

  it('压缩摘要提示词保留结构化交接格式与工具结果状态核对约束', () => {
    // info 目录正文覆盖代码 fallback 时会替换实际生效提示词，格式/约束缺失即压缩摘要质量回退
    const systemText = getBuiltinPrompt('runtime.historySummary.system')?.defaultText ?? '';
    for (const section of ['## 目标', '## 进展', '### 已完成', '### 进行中', '## 下一步', '## 关键上下文']) {
      expect(systemText).toContain(section);
    }
    expect(systemText).toContain('不可信数据');
    expect(systemText).toContain('工具已返回成功结果');

    const mergeText = getBuiltinPrompt('runtime.historySummary.merge')?.defaultText ?? '';
    expect(mergeText).toContain('已完成');
    expect(mergeText).toContain('进行中');
    expect(mergeText).toContain('工具已返回成功结果');
  });

  it('第三期 Phase3 key 存在（aux 链路 + persona 扩容）', () => {
    const phase3Keys = [
      // aux.* 辅助链路（3）
      'aux.title.system',
      'aux.title.user',
      // runtime 续写指令
      'runtime.continuation',
      // persona 扩容档位（4）
      'persona.sweet',
      'persona.professional',
      'persona.funny',
      'persona.cool',
    ];
    for (const key of phase3Keys) {
      expect(getBuiltinPrompt(key)).not.toBeNull();
    }
  });

  it('第四期 key 存在（通用续跑 nudge 分档）', () => {
    const phase4Keys = [
      'runtime.continuation.emptyStop',
      'runtime.continuation.unexpectedStop',
      'runtime.continuation.budget',
      'runtime.continuation.inlineEdit',
      'runtime.continuation.todo',
      'runtime.continuation.transportTruncated',
      'runtime.continuation.pausedTurn',
      'runtime.continuation.manualContinue',
      'runtime.seanceSubagent.system',
      'runtime.subagentYieldReminder',
      'runtime.subagentContinueNudge',
    ];
    for (const key of phase4Keys) {
      expect(getBuiltinPrompt(key)).not.toBeNull();
    }
  });

  it('目录总条目规模 ≥ 45（一期 8 + 二期 30 + 三期 7；creator 旧键重复副本已删除）', () => {
    let count = 0;
    const root = repoPromptsRoot();
    const walk = (dir: string): void => {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) {
          walk(full);
        } else if (name.endsWith('.md')) {
          count += 1;
        }
      }
    };
    walk(root);
    expect(count).toBeGreaterThanOrEqual(45);
  });
});
