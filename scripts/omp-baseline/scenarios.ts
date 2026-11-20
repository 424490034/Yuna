/** 六期 Wave 0 基线场景定义：长任务、工具、子代理、等待、浏览器、压缩、辅助服务。 */
import fs from 'node:fs';
import path from 'node:path';
import type { ScenarioDefinition } from './scenarioTypes';
import { createAuxServiceScenario } from './auxScenario';

export type {
  ScenarioDefinition,
  ScenarioDeps,
  ScenarioOutcome,
  ScenarioResult,
  ScenarioStatus,
} from './scenarioTypes';
export { runScenarios } from './runner';

/** 默认基线场景顺序。 */
export const DEFAULT_SCENARIO_IDS = [
  'longtask',
  'tools',
  'subagent',
  'wait',
  'browser',
  'compaction',
] as const;

/** 可选基线场景：需显式 --scenarios 指定（依赖独立调试环境）。 */
export const OPTIONAL_SCENARIO_IDS = ['auxservice'] as const;

/** 全部受支持的基线场景。 */
export const SUPPORTED_SCENARIO_IDS = [
  ...DEFAULT_SCENARIO_IDS,
  ...OPTIONAL_SCENARIO_IDS,
] as const;

/** 统计文本中命中的标记数。 */
function countMarkers(text: string, markers: string[]): number {
  return markers.filter((marker) => text.includes(marker)).length;
}

/** 生成 6 轮长任务场景。 */
function createLongTaskScenario(): ScenarioDefinition {
  return {
    id: 'longtask',
    title: '6 轮长任务与缓存前缀',
    run: async (deps) => {
      const replies: string[] = [];
      for (let index = 1; index <= 6; index += 1) {
        // info 明确禁止工具调用：否则模型偶发读写工作区，单轮 token/命中率会被工具轮污染
        const prompt =
          index === 1
            ? `第 1 轮：记住标记 OMP-LONG-${index}，不要调用任何工具，不要读写文件，只回复 OK-1。`
            : `第 ${index} 轮：继续保留之前的标记，并记住新标记 OMP-LONG-${index}，不要调用任何工具，不要读写文件，只回复 OK-${index}。`;
        const reply = await deps.sendAndWait(prompt, 'agent', 240_000);
        if (!reply.trim()) {
          throw new Error(`第 ${index} 轮没有返回文本`);
        }
        replies.push(reply);
      }
      return { status: 'pass', reply: replies.join(' | ') };
    },
  };
}

/** 生成 10 个工具结果场景。 */
function createToolsScenario(): ScenarioDefinition {
  return {
    id: 'tools',
    title: '10 个工具结果',
    run: async (deps) => {
      const markers = Array.from({ length: 10 }, (_, index) => `OMP-FIXTURE-${index + 1}`);
      const reply = await deps.sendAndWait(
        `请使用 read 逐个读取 ${deps.fixtureDir} 下的 10 个 fixture 文件，最后只回复每个文件的 OMP-FIXTURE 标记，用逗号分隔。`,
        'agent',
        300_000,
      );
      const hits = countMarkers(reply, markers);
      return {
        status: hits === 10 ? 'pass' : hits > 0 ? 'warn' : 'fail',
        reply,
        note: `命中 ${hits}/10 个 fixture 标记`,
      };
    },
  };
}

/** 生成子代理并行场景。 */
function createSubagentScenario(): ScenarioDefinition {
  return {
    id: 'subagent',
    title: '子代理并行与结果归集',
    run: async (deps) => {
      const reply = await deps.sendAndWait(
        `请使用 TaskCreate 并行派发 2 个 explore 子代理，分别读取 ${deps.fixtureDir}/fixture-01.txt 和 ${deps.fixtureDir}/fixture-02.txt，然后汇总两个 OMP-FIXTURE 标记。不要自己读取文件。`,
        'agent',
        300_000,
      );
      const hits = countMarkers(reply, ['OMP-FIXTURE-1', 'OMP-FIXTURE-2']);
      return {
        status: hits === 2 ? 'pass' : 'warn',
        reply,
        note: `命中 ${hits}/2 个子代理结果标记`,
      };
    },
  };
}

/** 生成后台命令等待场景。 */
function createWaitScenario(): ScenarioDefinition {
  return {
    id: 'wait',
    title: '后台命令与等待唤醒',
    run: async (deps) => {
      // info 独立脚本避免 cmd.exe 内嵌引号吞输出，12s 确保 wait 真正进入等待内核并等事件唤醒
      const marker = `OMP_WAIT_OK_${Date.now()}`;
      const scriptPath = path.join(deps.fixtureDir, 'wait-print.cjs');
      // info 命令使用工作区相对 POSIX 路径，避免 cmd.exe 对反斜杠与引号的二次解析吞掉输出
      const scriptArg = path.relative(deps.workspaceRoot, scriptPath).split(path.sep).join('/');
      fs.writeFileSync(
        scriptPath,
        `setTimeout(() => { process.stdout.write('${marker}\\n'); }, 12000);\n`,
        'utf8',
      );
      const reply = await deps.sendAndWait(
        `请使用 bash 工具以 async:true 启动命令 node ${scriptArg}，然后立即调用 wait 工具等待该后台任务完成；` +
          '不要读取脚本文件，也不要自己编造标记。最后只回复后台任务 stdout 中的标记原文。',
        'agent',
        300_000,
      );
      return {
        status: reply.includes(marker) ? 'pass' : 'warn',
        reply,
        note: `后台任务标记 ${marker}；wait 通过任务结算事件唤醒`,
      };
    },
  };
}

/** 生成内置浏览器场景。 */
function createBrowserScenario(): ScenarioDefinition {
  return {
    id: 'browser',
    title: '浏览器打开与读取',
    run: async (deps) => {
      const reply = await deps.sendAndWait(
        '请使用浏览器工具打开 https://httpbin.org/uuid，读取返回 JSON 中的 uuid 字段，只回复该 uuid。禁止使用 bash、curl 或其他命令行工具。',
        'agent',
        300_000,
      );
      const matched = reply.match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      return {
        status: matched ? 'pass' : 'warn',
        reply,
        note: matched ? `读取到 uuid ${matched[0]}` : '未读取到浏览器返回的 uuid',
      };
    },
  };
}

/** 生成长上下文压缩场景。 */
function createCompactionScenario(): ScenarioDefinition {
  return {
    id: 'compaction',
    title: '长上下文压缩',
    run: async (deps) => {
      // info 同会话先预热一轮，压缩轮才能读到前一轮缓存前缀；禁止工具调用避免预热轮膨胀
      await deps.sendAndWait('请记住标记 OMP-WARM-7019，不要调用任何工具，只回复 OK。', 'agent', 120_000);
      const fill = '基线上下文填充。'.repeat(3000);
      await deps.sendAndWait(`${fill}\n\n只回复 OK。`, 'agent', 300_000);
      const reply = await deps.sendAndWait('/compact', 'agent', 240_000);
      return {
        status: reply.trim() ? 'pass' : 'warn',
        reply,
        note: '同会话预热 1 轮后填充并压缩：第 1 轮预热、第 2 轮填充、第 3 轮本地压缩',
      };
    },
  };
}

/** 返回全部基线场景定义。 */
export function createScenarioDefinitions(): ScenarioDefinition[] {
  return [
    createLongTaskScenario(),
    createToolsScenario(),
    createSubagentScenario(),
    createWaitScenario(),
    createBrowserScenario(),
    createCompactionScenario(),
    createAuxServiceScenario(),
  ];
}
