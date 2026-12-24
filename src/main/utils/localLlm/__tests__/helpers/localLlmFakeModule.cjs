'use strict';

/**
 * 测试专用本地 LLM 假引擎。
 * 通过命令行参数选择行为模式，真实监听 127.0.0.1 并实现契约端点；
 * 令牌只从环境变量读取，不写入命令行、日志或响应。
 */

const http = require('node:http');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const token = process.env.YUNA_LOCAL_LLM_TOKEN || '';
const dataDir = process.env.YUNA_LOCAL_LLM_DATA_DIR || '';
const pidLog = process.env.FAKE_LOCAL_LLM_PID_LOG || '';
const requestLog = process.env.FAKE_LOCAL_LLM_REQUEST_LOG || '';
const rawMode = process.argv[2] || 'ok';
const modeParts = rawMode.split(':');
const mode = modeParts[0] || 'ok';
const modeParam = Number(modeParts[1] || '0');

function appendLog(file, record) {
  if (!file) {
    return;
  }
  fs.appendFileSync(file, JSON.stringify(record) + '\n');
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function failure(res, status, code) {
  sendJson(res, status, { ok: false, fault: { code, detail: null } });
}

const modelCapabilities = {
  text: true,
  vision: false,
  toolCalling: true,
  streaming: true,
  reasoning: false,
  speculativeDecoding: false,
  lora: false,
};

const advancedParameters = {
  contextSize: true,
  gpuLayers: true,
  threads: true,
  batchSize: true,
  ubatchSize: true,
  flashAttention: true,
  kvCacheQuantization: true,
  mmap: true,
  ropeScaling: true,
  tensorSplit: false,
  lora: false,
  visionProjector: true,
  speculativeDecoding: true,
  moeOffload: true,
  mlock: true,
  chatTemplate: true,
  extraArgs: true,
  thinking: true,
};

const modelRecord = {
  id: 'fake-model',
  displayName: 'Fake Model',
  family: 'fake',
  architecture: 'fake',
  quantization: 'q4_0',
  parameterCount: 1000,
  contextLength: 4096,
  sizeBytes: 1024,
  capabilities: modelCapabilities,
  pairing: {
    primary: { file: 'models/fake.gguf', sizeBytes: 1024 },
    mmproj: null,
    draft: null,
    lora: [],
  },
  loadable: true,
  estimatedMemoryBytes: 2048,
  unavailableReason: null,
};

const capabilitiesValue = {
  protocolVersion: 1,
  moduleVersion: '1.0.0',
  hardware: {
    platform: process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
    arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    cpuModel: 'Fake CPU',
    logicalCores: 4,
    totalMemoryBytes: 1024 * 1024 * 1024,
    availableMemoryBytes: 512 * 1024 * 1024,
    gpus: [],
  },
  backends: [{ kind: 'cpu', available: true, deviceCount: 1, version: null }],
  modelCapabilities,
  advancedParameters,
};

const instances = [];
let scannedAt = new Date().toISOString();

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        resolve(chunks.length === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function handleRequest(req, res) {
  const path = (req.url || '').split('?')[0];
  const authorized = token.length > 0 && req.headers.authorization === `Bearer ${token}`;
  appendLog(requestLog, { method: req.method, path, authorized });
  if (!authorized) {
    failure(res, 401, 'engine_auth_failed');
    return;
  }
  if (req.method === 'GET' && path === '/v1/health') {
    if (mode === 'health-fail') {
      failure(res, 503, 'engine_unavailable');
      return;
    }
    sendJson(res, 200, {
      ok: true,
      value: {
        protocolVersion: 1,
        moduleVersion: '1.0.0',
        ready: true,
        capabilitiesSummary: {
          backends: ['cpu'],
          features: ['streaming'],
          modelCount: 1,
        },
      },
    });
    return;
  }
  if (req.method === 'GET' && path === '/v1/capabilities') {
    if (mode === 'capabilities-invalid') {
      sendJson(res, 200, { ok: true, value: { broken: true } });
      return;
    }
    sendJson(res, 200, { ok: true, value: capabilitiesValue });
    return;
  }
  if (req.method === 'GET' && path === '/v1/models') {
    sendJson(res, 200, {
      ok: true,
      value: { protocolVersion: 1, scannedAt, models: [modelRecord] },
    });
    return;
  }
  if (req.method === 'POST' && path === '/v1/models/scan') {
    scannedAt = new Date().toISOString();
    appendLog(requestLog, { event: 'scan' });
    sendJson(res, 200, {
      ok: true,
      value: { protocolVersion: 1, scannedAt, models: [modelRecord] },
    });
    return;
  }
  if (req.method === 'GET' && path === '/v1/instances') {
    sendJson(res, 200, { ok: true, value: { instances } });
    return;
  }
  if (req.method === 'POST' && path === '/v1/instances/load') {
    readBody(req).then((body) => {
      const existing = instances.find((item) => item.modelId === body.modelId);
      if (existing) {
        existing.state = 'ready';
        sendJson(res, 200, { ok: true, value: { instance: existing } });
        return;
      }
      const instance = {
        id: 'inst-1',
        modelId: typeof body.modelId === 'string' ? body.modelId : 'fake-model',
        state: 'ready',
        backend: 'cpu',
        preset: body.preset || {},
        activeRequests: 0,
        queuedRequests: 0,
        progress: null,
        loadedAt: new Date().toISOString(),
        lastUsedAt: null,
        fault: null,
      };
      instances.push(instance);
      sendJson(res, 200, { ok: true, value: { instance } });
    });
    return;
  }
  const unloadMatch = /^\/v1\/instances\/([^/]+)\/unload$/.exec(path);
  if (req.method === 'POST' && unloadMatch) {
    const instanceId = decodeURIComponent(unloadMatch[1]);
    const instance = instances.find((item) => item.id === instanceId);
    if (!instance) {
      failure(res, 404, 'instance_not_found');
      return;
    }
    instance.state = 'unloaded';
    sendJson(res, 200, { ok: true, value: { instanceId, state: 'unloaded' } });
    return;
  }
  if (req.method === 'POST' && path === '/v1/chat/completions') {
    readBody(req).then((body) => {
      const completion = {
        id: 'chatcmpl-1',
        object: 'chat.completion',
        created: 1,
        model: typeof body.model === 'string' ? body.model : 'fake-model',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'hello' },
            finish_reason: 'stop',
          },
        ],
      };
      if (body.stream === true) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        const chunk = {
          id: 'chatcmpl-1',
          object: 'chat.completion.chunk',
          created: 1,
          model: completion.model,
          choices: [{ index: 0, delta: { content: 'hello' }, finish_reason: null }],
        };
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        const finalChunk = {
          ...chunk,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        };
        res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      sendJson(res, 200, { ok: true, value: completion });
    });
    return;
  }
  failure(res, 404, 'engine_request_failed');
}

function spawnGrandchild() {
  if (process.env.FAKE_LOCAL_LLM_GRANDCHILD === '0') {
    return;
  }
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  appendLog(pidLog, { grandchildPid: child.pid });
}

function main() {
  appendLog(pidLog, {
    pid: process.pid,
    argv: process.argv,
    dataDirPresent: dataDir.length > 0,
    tokenInArgv: token.length > 0 && process.argv.join(' ').includes(token),
  });

  if (mode === 'handshake-timeout') {
    spawnGrandchild();
    setInterval(() => {}, 1000);
    return;
  }
  if (mode === 'handshake-invalid') {
    spawnGrandchild();
    process.stdout.write('not-a-handshake\n');
    setInterval(() => {}, 1000);
    return;
  }

  spawnGrandchild();
  const server = http.createServer(handleRequest);
  const fixedPort = Number(process.env.FAKE_LOCAL_LLM_FIXED_PORT || '0');
  server.listen(fixedPort, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const handshakeDelay = mode === 'slow-handshake' ? modeParam || 300 : 0;
    setTimeout(() => {
      process.stdout.write(
        `${JSON.stringify({ protocolVersion: 1, port, moduleVersion: '1.0.0' })}\n`,
      );
      if (mode === 'crash-later') {
        setTimeout(() => process.exit(9), modeParam || 500);
      }
    }, handshakeDelay);
  });
}

main();
