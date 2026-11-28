// 13 步升级冒烟：OpenAI 兼容 Mock 模型服务（流式/工具调用/审批触发）
import fs from 'node:fs';
import http from 'node:http';
import {
  buildFinalResponse,
  buildToolResponse,
  pickFinalText,
  readBody,
  sendJson,
  streamFinal,
  streamToolCalls,
} from './mock-openai.mjs';
import { hasToolResult, isRecord, lastUserText } from './util.mjs';

/** 默认监听端口 */
const DEFAULT_PORT = 14113;

/** 端口重试次数 */
const PORT_RETRY = 20;

/**
 * 启动 Mock 模型服务
 * @param {{preferredPort?: number, workspaceRoot: string, logFile?: string}} options 参数
 */
export function startSmokeMockServer(options) {
  // 首选端口
  const preferredPort = options.preferredPort ?? DEFAULT_PORT;

  /** 记录请求摘要 */
  const logRequest = (kind, stream, userText) => {
    if (!options.logFile) {
      return;
    }
    try {
      fs.appendFileSync(
        options.logFile,
        `${new Date().toISOString()} kind=${kind} stream=${stream} user=${userText.slice(0, 120).replace(/\n/g, ' ')}\n`,
        'utf8',
      );
    } catch {
      // 日志写入失败不影响服务
    }
  };

  /** 处理 chat/completions 与 responses */
  const handleChat = async (request, response) => {
    // 原始请求体
    const raw = await readBody(request);
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      sendJson(response, 400, { error: { message: 'bad json' } });
      return;
    }
    // 用户文本
    const userText = lastUserText(body);
    // 是否流式
    const wantsStream = body.stream === true;
    // 是否包含工具结果
    const hasResult = hasToolResult(body);
    // 是否携带工具定义（仅工具轮才返回工具调用）
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
    // 审批用例首次调用返回写文件工具
    const isApproval = userText.includes('[SMOKE:APPROVAL]') && !hasResult && hasTools;
    logRequest(isApproval ? 'approval-tool' : 'final', wantsStream, userText);

    if (isApproval) {
      // 写文件工具调用（IDE 原生工具名与工作区相对路径）
      const toolNames = (body.tools ?? []).map((tool) => tool?.function?.name).filter((name) => typeof name === 'string');
      const writeToolName =
        ['write_file', 'write', 'Write', 'file_write'].find((candidate) => toolNames.includes(candidate)) ??
        toolNames.find((name) => /^write_/i.test(name)) ??
        'write';
      const writeTool = (body.tools ?? []).find((tool) => tool?.function?.name === writeToolName);
      const schemaProps = writeTool?.function?.parameters?.properties ?? {};
      const pathKey = ['path', 'file_path', 'relPath'].find((key) => key in schemaProps) ?? 'path';
      const contentKey = ['content', 'text', 'file_text'].find((key) => key in schemaProps) ?? 'content';
      const calls = [
        {
          name: writeToolName,
          args: { [pathKey]: 'approval-ok.txt', [contentKey]: 'SMOKE13-APPROVAL-OK\n' },
        },
      ];
      if (wantsStream) {
        streamToolCalls(response, 'APPROVAL', calls);
      } else {
        sendJson(response, 200, buildToolResponse('APPROVAL', calls));
      }
      return;
    }

    // 最终回复文本
    const finalText = pickFinalText(userText);
    if (wantsStream) {
      await streamFinal(response, 'FINAL', finalText);
    } else {
      sendJson(response, 200, buildFinalResponse('FINAL', finalText));
    }
  };

  /** 请求路由 */
  const handler = async (request, response) => {
    // 路径
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (request.method === 'GET' && pathname.endsWith('/models')) {
      sendJson(response, 200, {
        object: 'list',
        data: [{ id: 'e2e-mock', object: 'model', created: 0, owned_by: 'smoke13' }],
      });
      return;
    }
    if (request.method === 'POST' && (pathname.endsWith('/chat/completions') || pathname.endsWith('/responses'))) {
      await handleChat(request, response);
      return;
    }
    sendJson(response, 404, { error: { message: 'not found' } });
  };

  // 实际监听端口
  let boundPort = 0;
  // HTTP 服务
  const server = http.createServer((request, response) => {
    void handler(request, response).catch(() => {
      if (!response.headersSent) {
        sendJson(response, 500, { error: { message: 'mock error' } });
      } else {
        response.end();
      }
    });
  });

  return new Promise((resolve, reject) => {
    /** 尝试监听指定端口 */
    const listen = (port, attempt) => {
      server.once('error', (error) => {
        if (error?.code === 'EADDRINUSE' && attempt < PORT_RETRY) {
          listen(port + 1, attempt + 1);
          return;
        }
        reject(error);
      });
      server.listen(port, '127.0.0.1', () => {
        // 地址信息
        const address = server.address();
        boundPort = isRecord(address) && typeof address.port === 'number' ? address.port : port;
        resolve({
          port: boundPort,
          baseUrl: `http://127.0.0.1:${boundPort}`,
          close: () =>
            new Promise((done) => {
              try {
                server.closeAllConnections?.();
                server.close(() => done());
              } catch {
                done();
              }
            }),
        });
      });
    };
    listen(preferredPort, 0);
  });
}
