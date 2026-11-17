/**
 * @jest-environment node
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { errorHandler } from '../middleware/errorHandler';
import { createNatRouter } from '../routes/nat';
import { createGeoIpRouter } from '../routes/geoip';
import { createSpeedLimitRouter } from '../routes/speedLimit';
import {
  GeoIpService,
  type GeoIpSettings,
} from '../core/geoip';
import {
  NatService,
  type NatSettings,
} from '../core/nat';
import {
  SpeedLimitService,
  applySpeedLimitPatch,
  normalizeSpeedLimitSettings,
} from '../core/speedLimit';
import { serializeGeoIpDatabase } from '../../main/utils/aria2/geoip/parser';

/** NAT 设置 */
const natSettings: NatSettings = {
  enabled: true,
  preferredProtocol: 'auto',
  mappingTtl: 1200,
  gateway: '',
  remapOnNetworkChange: true,
  stunServers: ['stun.example.com:3478'],
  natTypeDetectionEnabled: true,
  portReachabilityCheckEnabled: false,
  portCheckerEndpoints: [],
  autoDiagnostic: false,
  diagnosticIntervalSec: 3600,
};

/** GeoIP 设置 */
const geoIpSettings: GeoIpSettings = {
  enabled: true,
  source: 'custom',
  customUrl: 'https://example.com/db.csv',
  autoUpdate: false,
  autoUpdateIntervalDays: 7,
  lastUpdatedAt: 0,
  databaseVersion: '',
  allowRemoteLookup: false,
};

/** 发送 JSON 请求 */
const requestJson = (
  port: number,
  route: string,
  method = 'GET',
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> | null }> =>
  new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method,
        headers: payload
          ? {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: Record<string, unknown> | null = null;
          if (raw) {
            try {
              parsed = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              parsed = null;
            }
          }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });

describe('Headless NAT / GeoIP / 限速路由', () => {
  let directory = '';
  let server: http.Server | null = null;
  let port = 0;
  const remap = jest.fn().mockResolvedValue(undefined);
  const changeGlobalOption = jest.fn().mockResolvedValue('OK');
  let speedState = normalizeSpeedLimitSettings({
    base: { download: 100, upload: 10 },
    alt: { download: 50, upload: 5 },
  });

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'yuna-headless-ops-'));
    const dbPath = join(directory, 'geoip.json');
    await writeFile(
      dbPath,
      serializeGeoIpDatabase({
        ranges: [{ start: 134744064, end: 134744319, countryCode: 'US' }],
        version: 'seed',
        source: 'custom',
        generatedAt: 1,
      }),
      'utf8',
    );

    const nat = new NatService({
      getSettings: () => natSettings,
      getEngine: () => ({ btPort: 21301, dhtPort: 26701, engineRunning: true }),
      getMappingStatus: () => ({
        clientActive: true,
        mappings: { 21301: true },
        lastError: '',
        lastAttemptAt: 0,
      }),
      remap,
      probeStun: jest.fn().mockResolvedValue({
        samples: [
          { ip: '8.8.8.8', port: 5000, server: 'a', elapsedMs: 1 },
          { ip: '8.8.8.8', port: 5000, server: 'b', elapsedMs: 2 },
        ],
        failures: [],
        elapsedMs: 3,
      }),
    });
    const geoip = new GeoIpService({
      dbPath,
      getSettings: () => geoIpSettings,
    });
    await geoip.start();
    const speedLimit = new SpeedLimitService({
      getSettings: () => speedState,
      saveSettings: (patch) => {
        speedState = applySpeedLimitPatch(speedState, patch);
        return speedState;
      },
      rpc: { changeGlobalOption },
      isEngineReady: () => true,
    });

    const app = express();
    app.use(express.json());
    app.use('/api', createNatRouter({ service: nat }));
    app.use('/api', createGeoIpRouter({ service: geoip }));
    app.use('/api', createSpeedLimitRouter({ service: speedLimit }));
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });

  it('NAT 状态、诊断与刷新接口', async () => {
    const status = await requestJson(port, '/api/nat/status');
    expect(status.status).toBe(200);
    expect(
      (status.body?.status as { engine: { btPort: number } }).engine.btPort,
    ).toBe(21301);

    const run = await requestJson(port, '/api/nat/diagnostics/run', 'POST');
    expect(run.status).toBe(200);
    expect(
      (run.body?.snapshot as { phase: string }).phase,
    ).toBe('succeeded');

    const refreshed = await requestJson(port, '/api/nat/remap', 'POST');
    expect(refreshed.status).toBe(200);
    expect(remap).toHaveBeenCalledTimes(1);
  });

  it('GeoIP 查询命中并拒绝非法地址', async () => {
    const hit = await requestJson(port, '/api/geoip/lookup', 'POST', {
      ip: '8.8.8.8',
    });
    expect(hit.status).toBe(200);
    expect(
      (hit.body?.results as Array<{ countryCode: string }>)[0].countryCode,
    ).toBe('US');

    const invalid = await requestJson(port, '/api/geoip/lookup', 'POST', {
      ip: 'not-an-ip',
    });
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_IP');

    const mixed = await requestJson(port, '/api/geoip/lookup', 'POST', {
      ip: '8.8.8.8',
      ips: ['8.8.8.8'],
    });
    expect(mixed.status).toBe(400);
  });

  it('限速查询、更新与非法 turtle 校验', async () => {
    const state = await requestJson(port, '/api/speed-limit');
    expect(state.status).toBe(200);
    expect(
      (state.body?.state as { effective: { download: number } }).effective
        .download,
    ).toBe(100);

    const updated = await requestJson(port, '/api/speed-limit', 'PUT', {
      base: { download: 200 },
    });
    expect(updated.status).toBe(200);
    expect(changeGlobalOption).toHaveBeenLastCalledWith({
      'max-overall-download-limit': '200',
      'max-overall-upload-limit': '10',
    });

    const invalid = await requestJson(port, '/api/speed-limit/turtle', 'POST', {
      turtle: 'turbo',
    });
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_SPEED_LIMIT');
  });
});
