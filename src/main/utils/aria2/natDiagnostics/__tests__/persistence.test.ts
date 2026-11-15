import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NatDiagnosticsStore } from '../persistence';
import type { NatDiagnosticResult } from '../../settings/types';

/** 构造诊断结果 */
const createDiagnostic = (): NatDiagnosticResult => ({
  runAt: 100,
  elapsedMs: 20,
  natType: 'full-cone',
  externalIp: '8.8.8.8',
  externalPort: 5000,
  gateway: '192.168.1.1',
  protocolAvailability: { upnp: true, natpmp: true, pcp: false },
  portReachability: { btListenPort: 'reachable', dhtListenPort: 'unknown' },
  portChecks: [],
  stunSampleCount: 2,
  healthScore: 'good',
  recommendations: [],
  errors: [],
});

describe('NatDiagnosticsStore', () => {
  it('保存后可恢复诊断结果与历史', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yuna-nat-store-'));
    const filePath = join(dir, 'nat-diagnostics.json');
    const store = new NatDiagnosticsStore(filePath);
    const diagnostic = createDiagnostic();
    store.save({
      version: 1,
      lastRunAt: 100,
      nextRunAt: 200,
      lastError: '',
      lastDiagnostic: diagnostic,
      history: [diagnostic],
    });

    const restored = store.load();
    expect(restored.lastDiagnostic?.externalIp).toBe('8.8.8.8');
    expect(restored.history).toHaveLength(1);
    expect(restored.nextRunAt).toBe(200);
    rmSync(dir, { recursive: true, force: true });
  });

  it('文件损坏时返回空状态', () => {
    const dir = mkdtempSync(join(tmpdir(), 'yuna-nat-store-'));
    const filePath = join(dir, 'nat-diagnostics.json');
    writeFileSync(filePath, '{broken', 'utf8');
    const store = new NatDiagnosticsStore(filePath);
    const restored = store.load();
    expect(restored.history).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });
});
