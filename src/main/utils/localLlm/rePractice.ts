/**
 * RE 练习（training kit）：读取 tasks.jsonl、列出任务集并按任务的 check 规则评分。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  RePracticeGrade,
  RePracticeInfo,
  RePracticeSet,
  RePracticeTask,
  ReTaskCheck,
} from '../../../shared/localLlm/rePractice';

// 任务 ID 格式
const TASK_ID_RE = /^[\w-]{1,80}$/;

// 任务集 ID 格式
const SET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

// 解析 tasks.jsonl
function parseTasks(text: string): RePracticeTask[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as RePracticeTask)
    .filter(
      (task) =>
        TASK_ID_RE.test(task.id) && task.binary && path.basename(task.binary) === task.binary,
    );
}

// 读取一个 tasks.jsonl 文件
async function readTasksFile(file: string): Promise<RePracticeTask[]> {
  const text = await fs.readFile(file, 'utf8');
  return parseTasks(text);
}

// 读取 kit 的全部任务（build 原任务集 + sets/* 生成的完整任务集）
export async function readKitTasks(kitDir: string): Promise<RePracticeTask[]> {
  const buildDir = path.join(kitDir, 'build');
  const original = await readTasksFile(path.join(buildDir, 'tasks.jsonl'));
  const out: RePracticeTask[] = original.map((task) => ({
    ...task,
    set: 'original',
    setDir: buildDir,
  }));
  const names = await fs.readdir(path.join(kitDir, 'sets')).catch(() => [] as string[]);
  for (const name of [...names].sort()) {
    if (!SET_ID_RE.test(name) || name === 'original') continue;
    const dir = path.join(kitDir, 'sets', name);
    const hasMeta = await fs
      .stat(path.join(dir, 'set.json'))
      .then((stat) => stat.isFile())
      .catch(() => false);
    const hasTasks = await fs
      .stat(path.join(dir, 'tasks.jsonl'))
      .then((stat) => stat.isFile())
      .catch(() => false);
    if (!hasMeta || !hasTasks) continue;
    const tasks = await readTasksFile(path.join(dir, 'tasks.jsonl')).catch(() => []);
    out.push(...tasks.map((task) => ({ ...task, set: name, setDir: dir })));
  }
  return out;
}

// 列出练习任务与任务集
export async function listPractice(kitDir: string): Promise<RePracticeInfo> {
  if (!kitDir.trim()) {
    return { sets: [], tasks: [], error: '尚未设置 training kit 目录。' };
  }
  try {
    const tasks = await readKitTasks(kitDir);
    const groups = new Map<string, RePracticeTask[]>();
    for (const task of tasks) {
      const id = task.set ?? 'original';
      const list = groups.get(id) ?? [];
      list.push(task);
      groups.set(id, list);
    }
    const sets: RePracticeSet[] = [];
    for (const [id, items] of groups) {
      let label = id === 'original' ? 'Original' : id;
      if (id !== 'original') {
        try {
          const meta = JSON.parse(
            await fs.readFile(path.join(kitDir, 'sets', id, 'set.json'), 'utf8'),
          ) as { label?: unknown };
          if (typeof meta.label === 'string' && meta.label.trim()) label = meta.label.trim();
        } catch {
          // 读取元数据失败时用任务集 ID 作为标签
        }
      }
      sets.push({
        id,
        label,
        count: items.length,
        families: [...new Set(items.map((task) => task.family))],
      });
    }
    return { sets, tasks, error: null };
  } catch (error) {
    return {
      sets: [],
      tasks: [],
      error: `无法读取 training kit：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

// 运行任务二进制
function runExe(
  exe: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      {
        ...(options.cwd ? { cwd: options.cwd } : {}),
        env: options.env ?? process.env,
        windowsHide: true,
        timeout: 30000,
        maxBuffer: 4 * 1024 * 1024,
      },
      (error, stdout) => {
        const code =
          error && typeof (error as { code?: unknown }).code === 'number'
            ? (error as { code: number }).code
            : error
              ? null
              : 0;
        resolve({ code, stdout: String(stdout) });
      },
    );
  });
}

// 规范化文本（用于 keyword）
function norm(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

// 解析 env 答案 "NAME=VALUE"
function parseEnvAnswer(answer: string): { name: string; value: string } | null {
  const index = answer.indexOf('=');
  if (index <= 0) return null;
  const name = answer.slice(0, index).trim();
  const value = answer.slice(index + 1).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
  return { name, value };
}

// 解析十六进制答案
function parseHexAnswer(answer: string): Buffer | null {
  const hex = answer
    .split(/[\s,]+/)
    .map((part) => part.replace(/^0x/i, ''))
    .join('');
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const bytes = Buffer.from(hex, 'hex');
  return bytes.length > 4096 ? null : bytes;
}

// 按任务的 check 规则判断答案是否正确
export async function checkAnswer(
  task: RePracticeTask,
  answer: string | null,
  exe: string,
): Promise<boolean> {
  if (!answer) return false;
  const check: ReTaskCheck = task.check;
  switch (check.type) {
    case 'exact':
      return check.normalize === 'lower'
        ? answer.toLowerCase() === check.value.toLowerCase()
        : answer === check.value;
    case 'keyword': {
      const text = norm(answer);
      return text.includes(norm(check.accept)) && !check.reject.some((item) => text.includes(norm(item)));
    }
    case 'run': {
      const result = await runExe(
        exe,
        check.args.map((arg) => arg.replaceAll('{answer}', answer)),
      );
      return result.code === check.expect_code && result.stdout.includes(check.expect_stdout);
    }
    case 'config': {
      const index = answer.indexOf(';');
      if (index < 0) return false;
      const fileName = answer.slice(0, index).trim();
      const setting = answer.slice(index + 1).trim();
      if (!setting.includes('=') || !fileName || path.basename(fileName) !== fileName) return false;
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 're-practice-'));
      try {
        await fs.writeFile(path.join(tmp, fileName), `${setting}\n`, 'utf8');
        const result = await runExe(exe, [], { cwd: tmp });
        return result.code === check.expect_code && result.stdout.includes(check.expect_stdout);
      } finally {
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
      }
    }
    case 'env': {
      const env = parseEnvAnswer(answer);
      if (!env) return false;
      const result = await runExe(exe, [], { env: { ...process.env, [env.name]: env.value } });
      return result.code === check.expect_code && result.stdout.includes(check.expect_stdout);
    }
    case 'file': {
      const bytes = parseHexAnswer(answer);
      if (!bytes) return false;
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 're-practice-'));
      try {
        const file = path.join(tmp, 'input.bin');
        await fs.writeFile(file, bytes);
        const result = await runExe(exe, [file]);
        return result.code === check.expect_code && result.stdout.includes(check.expect_stdout);
      } finally {
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
      }
    }
    default:
      return false;
  }
}

// 评分一个练习答案
export async function gradeTask(
  kitDir: string,
  task: RePracticeTask,
  answer: string | null,
): Promise<RePracticeGrade> {
  const exe = path.join(task.setDir ?? path.join(kitDir, 'build'), 'bin', task.id, task.binary);
  let passed = false;
  try {
    passed = await checkAnswer(task, answer, exe);
  } catch {
    passed = false;
  }
  return { taskId: task.id, passed, expected: task.answer };
}
