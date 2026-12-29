import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const read = (relative: string): string => readFileSync(join(root, relative), 'utf8');

describe('DSH CUA hardening patches', () => {
  it('keeps lease, heartbeat and holder labels on both CUA permission locks', () => {
    const source = read('node_modules/@deepseek-ai/dsh-cua/src/permission-store.ts');
    expect(source).toContain('CUA_LOCK_LEASE_MS = 60_000');
    expect(source).toContain('CUA_LOCK_HEARTBEAT_MS = 5_000');
    expect(source.match(/leaseMs: CUA_LOCK_LEASE_MS/g)).toHaveLength(2);
    expect(source.match(/heartbeatMs: CUA_LOCK_HEARTBEAT_MS/g)).toHaveLength(2);
    expect(source).toContain("label: 'cua-permissions'");
    expect(source).toContain('label: `cua-application:${id.slice(0, 12)}`');
  });

  it('tells the model not to continue typing after unconfirmed focus or value writes', () => {
    const guidance = read('node_modules/@deepseek-ai/dsh-cua/lib/guidance.js');
    expect(guidance).toContain('FOCUS_NOT_CONFIRMED');
    expect(guidance).toContain('never follow with typeText, pressKey, or paste');
    expect(guidance).toContain('Protected fields report only non-empty presence, never text or length');
    expect(guidance).toContain('ACTION_PENDING');
  });

  it('keeps captured output in the aborted program failure path', () => {
    const source = read('node_modules/@deepseek-ai/dsh-tool-registry-ptc/src/ptc.ts');
    const lib = read('node_modules/@deepseek-ai/dsh-tool-registry-ptc/lib/index.js');
    expect(source).toContain('Captured output before cancellation');
    expect(source).toMatch(/const logsText = logs\.length > 0 && !hasImages[\s\S]*?before cancellation/);
    expect(lib).toContain('Captured output before cancellation');
  });
});
