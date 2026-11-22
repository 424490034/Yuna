/**
 * @jest-environment node
 */
// 五类模块端到端：启停、租约空闲、日志/状态与换届恢复。

import { BROWSER_RELAY_MODULE_KIND } from '../../../../browser/browserRelayDaemonModule';
import { DISASM_MODULE_KIND } from '../../../../disasm/daemonModule';
import { AGENT_MESH_KIND, AGENT_MESH_ROOM_KEY } from '../../../../irc/meshProtocolCore';
import { SPEECH_MODULE_KIND } from '../../../../voice/speechFrames';
import { MCP_MODULE_KIND } from '../../../../../mcp/host/contract';
import type { OpenResult, UnitPolicy, UnitSnapshot } from '../protocol';
import {
  browserParams,
  createHarness,
  disposeHarness,
  dsmParams,
  isAlive,
  mcpParams,
  mcpSpec,
  speechParams,
  unitByKey,
  waitFor,
  type Harness,
} from './helpers/moduleE2eHarness';

// 测试级超时：子进程与换届串行操作需要更宽窗口
jest.setTimeout(30_000);

/** speech 常驻 worker 脚本 */
const SPEECH_WORKER = 'setInterval(() => {}, 1000);';

/** 五类模块打开结果 */
interface OpenedModules {
  /** mcp 单位 */
  mcp: OpenResult;
  /** dsm 单位 */
  dsm: OpenResult;
  /** browser 单位 */
  browser: OpenResult;
  /** speech 单位 */
  speech: OpenResult;
  /** agents 单位 */
  agents: OpenResult;
}

/** 打开五类模块，供生命周期断言复用 */
async function openFive(
  harness: Harness,
  suffix: string,
  policy?: Partial<UnitPolicy>,
): Promise<OpenedModules> {
  const common = { awaitReady: true, ...(policy === undefined ? {} : { policy }) };
  const mcp = await harness.table.open(harness.connection, {
    kind: MCP_MODULE_KIND,
    scope: { kind: 'global' },
    key: `mcp-${suffix}`,
    params: mcpParams(),
    ...common,
  });
  const dsm = await harness.table.open(harness.connection, {
    kind: DISASM_MODULE_KIND,
    scope: { kind: 'global' },
    key: `dsm-${suffix}`,
    params: dsmParams(harness.dir),
    ...common,
  });
  const browser = await harness.table.open(harness.connection, {
    kind: BROWSER_RELAY_MODULE_KIND,
    scope: { kind: 'global' },
    key: `browser-${suffix}`,
    params: browserParams(),
    ...common,
  });
  const speech = await harness.table.open(harness.connection, {
    kind: SPEECH_MODULE_KIND,
    scope: { kind: 'global' },
    key: 'tts:e2e:auto',
    params: speechParams(harness.dir, SPEECH_WORKER),
    ...common,
  });
  const agents = await harness.table.open(harness.connection, {
    kind: AGENT_MESH_KIND,
    scope: { kind: 'project', dir: harness.dir },
    key: AGENT_MESH_ROOM_KEY,
    ...common,
  });
  return { mcp, dsm, browser, speech, agents };
}

/** 读取单位快照 */
function snapshotOf(harness: Harness, unitId: string): UnitSnapshot | undefined {
  return harness.table.list({ op: 'list' }).units.find((unit) => unit.id === unitId);
}

/** 判断是否已按指定原因进入终态 */
function terminalWithReason(harness: Harness, unitId: string, reason: string): boolean {
  const snapshot = snapshotOf(harness, unitId);
  return (
    snapshot !== undefined &&
    (snapshot.state === 'exited' || snapshot.state === 'failed') &&
    snapshot.exitReason === reason
  );
}

describe('五类 daemon 模块端到端', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await createHarness();
  });

  afterEach(async () => {
    await disposeHarness(harness);
  });

  // 五类模块均可启动、读写状态与日志，并在租约释放后按空闲策略停止
  it('启动五类模块并空闲停止', async () => {
    const opened = await openFive(harness, 'idle', { hold: 'leases', idleMs: 40 });
    const results = Object.values(opened);
    const kinds = new Set(harness.table.list({ op: 'list' }).units.map((unit) => unit.kind));
    expect(kinds).toEqual(
      new Set([
        MCP_MODULE_KIND,
        DISASM_MODULE_KIND,
        BROWSER_RELAY_MODULE_KIND,
        SPEECH_MODULE_KIND,
        AGENT_MESH_KIND,
      ]),
    );
    for (const result of results) expect(result.unit.state).toBe('ready');

    const mcpReply = await harness.table.call(harness.connection, {
      op: 'call',
      module: MCP_MODULE_KIND,
      method: 'resolve',
      params: mcpSpec(),
    });
    expect(mcpReply.result).toEqual({ era: 'modern' });
    const dsmStatus = await harness.table.call(harness.connection, {
      op: 'call',
      module: DISASM_MODULE_KIND,
      method: 'status',
      unit: opened.dsm.unit.id,
    });
    expect(dsmStatus.result).toMatchObject({ backend: null, skipped: true });
    const browserStatus = await harness.table.call(harness.connection, {
      op: 'call',
      module: BROWSER_RELAY_MODULE_KIND,
      method: 'status',
      unit: opened.browser.unit.id,
    });
    expect(browserStatus.result).toBeNull();
    expect(unitByKey(harness, AGENT_MESH_ROOM_KEY)?.label).toBe('agent mesh');
    expect(unitByKey(harness, 'tts:e2e:auto')?.label).toContain('speech');
    const speechPid = opened.speech.unit.pids[0];
    expect(isAlive(speechPid)).toBe(true);

    for (const result of results) {
      const logs = await harness.table.logs({
        op: 'logs',
        unit: result.unit.id,
        lines: 5,
        head: true,
        follow: false,
        timeoutMs: 0,
      });
      expect(logs.text).toContain('open');
      expect(logs.text).not.toContain(harness.dir);
    }

    for (const result of results) {
      if (!result.lease) throw new Error('expected lease');
      harness.table.release(harness.connection, result.lease);
    }
    const ids = results.map((result) => result.unit.id);
    await waitFor(() => ids.every((id) => terminalWithReason(harness, id, 'idle')));
    await waitFor(() => !isAlive(speechPid));
  });

  // 换届时 mcp/dsm/browser 可从快照恢复，speech/agents 无快照则结算为终态
  it('换届恢复可重建模块并结算不可重建模块', async () => {
    const opened = await openFive(harness, 'reexec');
    await harness.table.prepareReexec();
    for (const result of Object.values(opened)) {
      expect(terminalWithReason(harness, result.unit.id, 'daemon re-exec')).toBe(true);
    }
    await harness.table.shutdown(true);
    harness.store.close();

    const resumed = await createHarness({ dir: harness.dir, resumed: true });
    try {
      const units = resumed.table.list({ op: 'list' }).units;
      const byKey = new Map(units.map((unit) => [unit.key, unit]));
      expect(byKey.get('mcp-reexec')?.state).toBe('ready');
      expect(byKey.get('dsm-reexec')?.state).toBe('ready');
      expect(byKey.get('browser-reexec')?.state).toBe('ready');
      expect(byKey.get('tts:e2e:auto')?.state).toBe('exited');
      expect(byKey.get(AGENT_MESH_ROOM_KEY)?.state).toBe('exited');
      expect(byKey.get('tts:e2e:auto')?.exitReason).toBe('previous daemon exited');
      expect(byKey.get(AGENT_MESH_ROOM_KEY)?.exitReason).toBe('previous daemon exited');

      const dsmStatus = await resumed.table.call(resumed.connection, {
        op: 'call',
        module: DISASM_MODULE_KIND,
        method: 'status',
        unit: { kind: DISASM_MODULE_KIND, scope: { kind: 'global' }, key: 'dsm-reexec' },
      });
      expect((dsmStatus.result as { backend?: unknown }).backend).toBeNull();
      const browserStatus = await resumed.table.call(resumed.connection, {
        op: 'call',
        module: BROWSER_RELAY_MODULE_KIND,
        method: 'status',
        unit: { kind: BROWSER_RELAY_MODULE_KIND, scope: { kind: 'global' }, key: 'browser-reexec' },
      });
      expect(browserStatus.result).toBeNull();
      const mcpReply = await resumed.table.call(resumed.connection, {
        op: 'call',
        module: MCP_MODULE_KIND,
        method: 'resolve',
        params: mcpSpec(),
      });
      expect(mcpReply.result).toEqual({ era: 'modern' });
    } finally {
      await disposeHarness(resumed);
    }
  });
});
