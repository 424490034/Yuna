// info 五期提示词搬运验收：结果整形契约、批量读取指引、子代理协作收敛与门控生效
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  scanBuiltinPromptCatalogFromDir,
  getBuiltinPrompt,
} from '../builtinPromptCatalog';
import {
  assembleAdaptiveIdeCore,
  assembleAdaptivePromptSections,
  type IdePromptCapabilityDescriptor,
} from '../../chat/idePromptAssemblerCore';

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

/** 读取指定内置提示词正文（缺失时抛错，避免空断言静默通过） */
function promptText(key: string): string {
  const text = getBuiltinPrompt(key)?.defaultText ?? '';
  if (!text) {
    throw new Error(`内置提示词缺失: ${key}`);
  }
  return text;
}

describe('五期提示词契约', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('ide-core 声明结果整形契约与隐藏行恢复方式', () => {
    const text = promptText('agent.ide.core');
    expect(text).toContain('Results are shaped before you see them');
    expect(text).toContain('… lines A-B elided');
    expect(text).toContain('Elided lines are hidden, not missing');
    expect(text).toContain('[output truncated: ...]');
    expect(text).toContain('instead of re-running the command');
  });

  it('ide-core 批量读取与按比例验证指引就位', () => {
    const text = promptText('agent.ide.core');
    expect(text).toContain('batch all independent reads/searches/checks into one turn');
    expect(text).toContain('Read small files whole');
    expect(text).toContain('NEVER re-read content you already have');
    expect(text).toContain('Verify proportionally');
    expect(text).toContain('Add a regression test only when no existing test covers the path');
  });

  it('ide-core 委派协作收敛：禁止广播与进度公告', () => {
    const text = promptText('agent.ide.core');
    expect(text).not.toContain('broadcast: `agent://all`');
    expect(text).toContain('only when blocked');
    expect(text).toContain('NEVER broadcast or send progress notes');
  });

  it('子代理协作收敛：禁止广播与改前协调公告', () => {
    const text = promptText('agent.subagent.base');
    expect(text).not.toContain('向全部可见同伴广播');
    expect(text).not.toContain('修改前先向可能拥有该文件的同伴发消息协调');
    expect(text).toContain('禁止广播：不要使用 `agent://all`');
    expect(text).toContain('仅发送会阻塞你的提问或阻塞/决策报告');
    expect(text).toContain('禁止等待同伴或主会话的进度');
  });

  it('只读能力（无 grep/glob）仍保留整读与不重复读取指引', () => {
    const ideCore = promptText('agent.ide.core');
    const base = promptText('agent.system.base');
    const descriptor: IdePromptCapabilityDescriptor = {
      hasWorkspace: true,
      nativeToolMode: true,
      mode: 'default',
      toolNames: new Set(['read', 'edit']),
    };
    const assembled = assembleAdaptivePromptSections(descriptor, base, ideCore).join('\n\n');
    expect(assembled).toContain('batch all independent reads/searches/checks into one turn');
    expect(assembled).toContain('Read small files whole');
    expect(assembled).toContain('NEVER re-read content you already have');
    expect(assembled).toContain('Verify proportionally');
  });

  it('缺 read 时批量读取执行纪律仍保留，整读指引随能力移除', () => {
    const ideCore = promptText('agent.ide.core');
    const base = promptText('agent.system.base');
    const descriptor: IdePromptCapabilityDescriptor = {
      hasWorkspace: true,
      nativeToolMode: true,
      mode: 'default',
      toolNames: new Set(['grep', 'glob']),
    };
    const assembled = assembleAdaptivePromptSections(descriptor, base, ideCore).join('\n\n');
    expect(assembled).toContain('batch all independent reads/searches/checks into one turn');
    expect(assembled).toContain('Verify proportionally');
    expect(assembled).not.toContain('Read small files whole');
  });

  it('结果整形契约随 read 能力门控：缺 read 时整段移除', () => {
    const ideCore = promptText('agent.ide.core');
    const withRead = assembleAdaptiveIdeCore(
      {
        hasWorkspace: true,
        nativeToolMode: true,
        mode: 'default',
        toolNames: new Set(['read', 'grep', 'glob']),
      },
      ideCore,
    );
    expect(withRead).toContain('Results are shaped before you see them');
    const withoutRead = assembleAdaptiveIdeCore(
      {
        hasWorkspace: true,
        nativeToolMode: true,
        mode: 'plan',
        toolNames: new Set(['grep', 'glob']),
      },
      ideCore,
    );
    expect(withoutRead).not.toContain('Results are shaped before you see them');
  });
});
