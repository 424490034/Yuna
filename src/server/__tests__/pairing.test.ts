/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDeviceTokenStore } from '../auth/deviceTokenStore';
import { createPairingService, PairingError } from '../auth/pairing';

describe('pairing service', () => {
  let tempDir = '';
  let store: ReturnType<typeof createDeviceTokenStore>;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-pairing-'));
    store = createDeviceTokenStore(path.join(tempDir, 'tokens.json'));
    store.load();
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('审批后令牌只下发一次', () => {
    const service = createPairingService({ store });
    const request = service.request({ clientName: 'nas-cli' });
    expect(request.userCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(service.poll(request.requestId).status).toBe('pending');

    service.approve(request.requestId);
    const first = service.poll(request.requestId);
    expect(first.status).toBe('approved');
    expect(first.token).toBeTruthy();
    expect(store.verify(first.token ?? '')).toBe(true);

    const second = service.poll(request.requestId);
    expect(second.token).toBeUndefined();
    expect(second.status).toBe('approved');
  });

  it('拒绝后不可审批', () => {
    const service = createPairingService({ store });
    const request = service.request({ clientName: 'cli' });
    service.deny(request.requestId);
    expect(service.poll(request.requestId).status).toBe('denied');
    expect(() => service.approve(request.requestId)).toThrow(PairingError);
  });

  it('请求过多返回限流错误', () => {
    const service = createPairingService({ store, maxRequests: 1 });
    service.request({ clientName: 'one' });
    expect(() => service.request({ clientName: 'two' })).toThrow(
      '配对请求过于频繁',
    );
  });
});
