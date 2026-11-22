/** @jest-environment node */

import path from 'node:path';

import { createDsmEvalPrelude } from '../../disasm/evalPrelude';
import { DsmService } from '../../disasm/service';
import { normalizeDisassemblerSettings } from '../../disasm/settings';
import type { DisasmAvailability } from '../../disasm/install';
import type { EvalSession, EvalSessionCellResult } from '../evalSessionCore';
import { createEvalSession } from '../evalSessionCore';
import { makeTempDir, removeTempDir, stringEnv, writeTempFile } from '../../disasm/__tests__/helpers/temp';

const FIXTURE = path.join(__dirname, '../../disasm/__tests__/fixtures/protocolWorker.cjs');
const IDA_AVAILABLE: DisasmAvailability = { ida: 'C:\\fake-ida', ghidra: false };

// 断言单元格成功并返回文本
function requireText(result: EvalSessionCellResult): string {
  expect(result.status).toBe('ok');
  return result.output?.text ?? '';
}

describe('dsm prelude 挂载到 eval 宿主', () => {
  jest.setTimeout(30_000);
  const dirs: string[] = [];
  const services: DsmService[] = [];
  let session: EvalSession | null = null;

  afterEach(async () => {
    session?.dispose();
    session = null;
    await Promise.all(services.map((service) => service.host.dispose()));
    services.length = 0;
  });

  afterAll(() => {
    for (const dir of dirs) {
      removeTempDir(dir);
    }
  });

  function temp(prefix: string): string {
    const dir = makeTempDir(prefix);
    dirs.push(dir);
    return dir;
  }

  // 创建真实协议 worker 支撑的 dsm 服务
  function createService(root: string, backend: 'ida' | 'none'): DsmService {
    const settings = normalizeDisassemblerSettings({
      'disassembler.backend': backend,
      'disassembler.maxOpen': 2,
      'disassembler.idleCloseSec': 0,
    });
    const service = new DsmService({
      settings,
      storeRoot: path.join(root, 'data'),
      cwd: root,
      availability: backend === 'none' ? { ghidra: false } : IDA_AVAILABLE,
      resolveRuntime: async () => ({
        command: process.execPath,
        baseArgs: [FIXTURE],
        env: stringEnv(),
      }),
    });
    services.push(service);
    return service;
  }

  it('JS 单元格可 open/list/view/close', async () => {
    const root = temp('eval-dsm-js');
    const dbPath = writeTempFile(root, 'sample.i64', 'db');
    const service = createService(root, 'ida');
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 10_000,
      preludes: [createDsmEvalPrelude(service)],
    });

    expect(requireText(await session.runCell({ code: `await dsm.open(${JSON.stringify(dbPath)})` }))).toContain(
      'sample.i64',
    );
    expect(requireText(await session.runCell({ code: 'await dsm.list()' }))).toContain('sample.i64');
    expect(requireText(await session.runCell({ code: 'await dsm.get().then((db) => db.view("main"))' }))).toBe(
      'view:pseudocode',
    );
    expect(requireText(await session.runCell({ code: 'await dsm.get().then((db) => db.handle())' }))).toMatch(
      /^dsm:\/\/ida\//,
    );
    expect(requireText(await session.runCell({ code: 'await dsm.get().then((db) => db.close())' }))).toBe('null');
  });

  it('JS 后端不可用时明确降级', async () => {
    const root = temp('eval-dsm-js-none');
    const service = createService(root, 'none');
    session = await createEvalSession({
      language: 'js',
      perCellTimeoutMs: 10_000,
      preludes: [createDsmEvalPrelude(service)],
    });

    const text = requireText(
      await session.runCell({
        code: 'try { await dsm.open("missing.i64"); "opened" } catch (error) { error.message }',
      }),
    );
    expect(text).toContain('disabled or unavailable');
  });

  it('Python 单元格可通过 prelude 调用 dsm', async () => {
    const root = temp('eval-dsm-py');
    const dbPath = writeTempFile(root, 'sample.i64', 'db');
    const service = createService(root, 'ida');
    session = await createEvalSession({
      language: 'python',
      perCellTimeoutMs: 15_000,
      preludes: [createDsmEvalPrelude(service)],
    });

    const code = [
      'import asyncio',
      'async def _main():',
      `    db = await dsm.open(${JSON.stringify(dbPath)})`,
      '    text = await db.view("main")',
      '    await db.close()',
      '    return text',
      'asyncio.run(_main())',
    ].join('\n');

    expect(requireText(await session.runCell({ code }))).toBe('view:pseudocode');
  });
});
