/** @jest-environment node */

import path from 'node:path';

import { DisasmUnavailableError } from '../errors';
import { DsmService } from '../service';
import { normalizeDisassemblerSettings } from '../settings';
import type { DisasmAvailability } from '../install';
import { minimalElf } from './helpers/binaries';
import { makeTempDir, removeTempDir, stringEnv, writeTempFile } from './helpers/temp';

const FIXTURE = path.join(__dirname, 'fixtures', 'protocolWorker.cjs');
const IDA_AVAILABLE: DisasmAvailability = { ida: 'C:\\fake-ida', ghidra: false };

describe('DsmService 与进程内 host', () => {
  jest.setTimeout(20_000);
  const dirs: string[] = [];
  const services: DsmService[] = [];

  afterEach(async () => {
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

  function createService(root: string, overrides: {
    backend?: 'auto' | 'ida' | 'ghidra' | 'binja' | 'none';
    availability?: DisasmAvailability;
    maxOpen?: number;
  } = {}): DsmService {
    const settings = normalizeDisassemblerSettings({
      'disassembler.backend': overrides.backend ?? 'ida',
      'disassembler.maxOpen': overrides.maxOpen ?? 2,
      'disassembler.idleCloseSec': 0,
    });
    const service = new DsmService({
      settings,
      storeRoot: path.join(root, 'data'),
      cwd: root,
      availability: overrides.availability ?? IDA_AVAILABLE,
      resolveRuntime: async () => ({
        command: process.execPath,
        baseArgs: [FIXTURE],
        env: stringEnv(),
      }),
    });
    services.push(service);
    return service;
  }

  it('完整 API 契约：open/list/get/view/exec/rename/comment/setType/makeFunction/save/close/handle', async () => {
    const root = temp('dsm-api');
    const db = writeTempFile(root, 'sample.i64', 'db');
    const service = createService(root);

    const opened = (await service.invoke({ action: 'open', path: db })) as Record<string, unknown>;
    expect(opened.backend).toBe('ida');
    expect(opened.lease).toEqual(expect.any(String));
    expect(String(opened.handle)).toMatch(/^dsm:\/\/ida\//);
    expect(String(opened.path).endsWith('sample.i64')).toBe(true);
    const lease = String(opened.lease);
    const handle = String(opened.handle);

    const listed = (await service.invoke({ action: 'list' })) as Array<Record<string, unknown>>;
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(opened.id);

    await expect(
      service.invoke({ action: 'view', lease, backend: 'ida', view: 'main' }),
    ).resolves.toBe('view:pseudocode');
    await expect(
      service.invoke({ action: 'view', lease, backend: 'ida', view: 'main:asm' }),
    ).resolves.toBe('view:asm');
    await expect(
      service.invoke({ action: 'view', lease, backend: 'ida', view: 'imports' }),
    ).resolves.toBe('view:imports');

    await expect(
      service.invoke({ action: 'exec', lease, backend: 'ida', code: '1 + 2' }),
    ).resolves.toEqual({ output: '1 + 2', value: null, error: null });

    await expect(
      service.invoke({ action: 'rename', lease, backend: 'ida', target: 'main', name: 'entry' }),
    ).resolves.toEqual({ method: 'rename', params: { target: 'main', name: 'entry' } });

    await expect(
      service.invoke({
        action: 'comment',
        lease,
        backend: 'ida',
        target: 0x1000,
        text: 'note',
        repeatable: true,
      }),
    ).resolves.toEqual({ method: 'comment', params: { target: 4096, text: 'note', repeatable: true } });

    await expect(
      service.invoke({ action: 'setType', lease, backend: 'ida', target: 'main', decl: 'int' }),
    ).resolves.toEqual({ method: 'set_type', params: { target: 'main', decl: 'int' } });

    await expect(
      service.invoke({ action: 'makeFunction', lease, backend: 'ida', target: 0x2000 }),
    ).resolves.toEqual({ method: 'make_function', params: { target: 8192 } });

    await expect(service.invoke({ action: 'handle', lease })).resolves.toBe(handle);
    await expect(service.invoke({ action: 'save', lease, backend: 'ida' })).resolves.toEqual({
      path: db,
    });

    const fetched = (await service.invoke({ action: 'get', ref: handle })) as Record<string, unknown>;
    expect(fetched.id).toBe(opened.id);
    const secondLease = String(fetched.lease);
    expect(secondLease).not.toBe(lease);

    await expect(service.invoke({ action: 'close', lease, backend: 'ida' })).resolves.toBeNull();
    await expect(service.invoke({ action: 'close', lease: secondLease, backend: 'ida' })).resolves.toBeNull();
    await expect(service.invoke({ action: 'get', ref: handle })).rejects.toBeInstanceOf(Error);
  });

  it('通过可移植 handle 重新打开同一数据库', async () => {
    const root = temp('dsm-handle');
    const db = writeTempFile(root, 'sample.i64', 'db');
    const service = createService(root);
    const opened = (await service.invoke({ action: 'open', path: db })) as Record<string, unknown>;
    const lease = String(opened.lease);
    const handle = String(opened.handle);
    const reopened = (await service.invoke({ action: 'open', path: handle })) as Record<string, unknown>;
    expect(reopened.id).toBe(opened.id);
    expect(reopened.handle).toBe(handle);
    await service.invoke({ action: 'close', lease: String(reopened.lease), backend: 'ida' });
    await service.invoke({ action: 'close', lease, backend: 'ida' });
  });

  it('none 后端明确降级', async () => {
    const root = temp('dsm-none');
    const db = writeTempFile(root, 'sample.i64', 'db');
    const service = createService(root, { backend: 'none' });
    await expect(service.invoke({ action: 'open', path: db })).rejects.toBeInstanceOf(
      DisasmUnavailableError,
    );
    const status = service.status();
    expect(status.backend).toBeNull();
    expect(status.skipped).toBe(true);
    expect(String(status.skipReason)).toContain('no disassembler backend');
  });

  it('显式后端缺失时明确降级且不回落', async () => {
    const root = temp('dsm-binja');
    const db = writeTempFile(root, 'sample.bndb', 'db');
    const service = createService(root, {
      backend: 'binja',
      availability: { ghidra: true },
    });
    await expect(service.invoke({ action: 'open', path: db })).rejects.toBeInstanceOf(
      DisasmUnavailableError,
    );
  });

  it('裸二进制 read 返回元数据且不需要后端', async () => {
    const root = temp('dsm-read');
    const elf = writeTempFile(root, 'sample.elf', minimalElf());
    const service = createService(root, { backend: 'none' });
    const result = (await service.invoke({ action: 'read', path: elf })) as Record<string, unknown>;
    expect(String(result.text)).toContain('ELF 64-bit little-endian');
    expect(String(result.text)).toContain('Analysis disabled');
  });

  it('显式视图在无后端时降级', async () => {
    const root = temp('dsm-read-view');
    const elf = writeTempFile(root, 'sample.elf', minimalElf());
    const service = createService(root, { backend: 'none' });
    await expect(
      service.invoke({ action: 'read', path: elf, view: 'overview' }),
    ).rejects.toBeInstanceOf(DisasmUnavailableError);
  });

  it('prelude 暴露 dsm 命名空间', () => {
    const root = temp('dsm-prelude');
    const service = createService(root);
    const prelude = service.prelude();
    expect(prelude.javascript).toContain('scope.dsm');
    expect(prelude.javascript).toContain('setType');
    expect(prelude.javascript).toContain('makeFunction');
    expect(prelude.python).toContain('def _make_dsm');
    expect(prelude.python).toContain('set_type');
  });

  it('参数缺失给出明确错误', async () => {
    const root = temp('dsm-invalid');
    const service = createService(root);
    await expect(service.invoke({ action: 'view' })).rejects.toThrow('lease is required');
    await expect(service.invoke({ action: 'open' })).rejects.toThrow('path is required');
  });

  it('maxOpen 淘汰空闲数据库并允许重新打开', async () => {
    const root = temp('dsm-lru');
    const first = writeTempFile(root, 'first.i64', 'db1');
    const second = writeTempFile(root, 'second.i64', 'db2');
    const service = createService(root, { maxOpen: 1 });
    const opened = (await service.invoke({ action: 'open', path: first })) as Record<string, unknown>;
    await service.invoke({ action: 'close', lease: String(opened.lease), backend: 'ida' });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 20);
    });
    const next = (await service.invoke({ action: 'open', path: second })) as Record<string, unknown>;
    expect(String(next.path).endsWith('second.i64')).toBe(true);
    const listed = (await service.invoke({ action: 'list' })) as Array<Record<string, unknown>>;
    expect(listed).toHaveLength(1);
    await service.invoke({ action: 'close', lease: String(next.lease), backend: 'ida' });
  });

  it('多个数据库打开时 get 无 ref 需明确指定', async () => {
    const root = temp('dsm-multi');
    const first = writeTempFile(root, 'first.i64', 'db1');
    const second = writeTempFile(root, 'second.i64', 'db2');
    const service = createService(root, { maxOpen: 3 });
    const openedFirst = (await service.invoke({ action: 'open', path: first })) as Record<string, unknown>;
    const openedSecond = (await service.invoke({ action: 'open', path: second })) as Record<string, unknown>;
    await expect(service.invoke({ action: 'get' })).rejects.toThrow('Multiple databases open');
    await service.invoke({ action: 'close', lease: String(openedFirst.lease), backend: 'ida' });
    await service.invoke({ action: 'close', lease: String(openedSecond.lease), backend: 'ida' });
  });
});
