/**
 * localEmbeddingRoute — IDE 本地知识库 embedding 模型对 Super Agent 暴露的 HTTP 面
 *
 * Super Agent（osa-server）只认 OpenAI 兼容的 /models + /embeddings 协议：
 * - POST /status         状态查询（SA 设置页据此展示「IDE 本地知识库模型」是否可用）
 * - GET  /v1/models      OpenAI 兼容模型列表（返回本地知识库模型）
 * - POST /v1/embeddings  OpenAI 兼容向量接口（调用 IDE 本地 Qwen3 Embedding 推理）
 *
 * 挂载在 nodeServer 的 /api/ide/local-embedding 下（经 /api 的 localNetworkCheck 限本机访问）。
 */
import express from 'express';
import {
  LOCAL_EMBEDDING_DIMENSIONS,
  LOCAL_EMBEDDING_MODEL_ID,
  LOCAL_EMBEDDING_MODEL_NAME,
} from '../../../../../shared/localEmbeddingConstants';
import { localEmbeddingDownloadService } from '../../../aiRuntime/inference/LocalEmbeddingDownloadService';
import { embedTexts } from '../../../aiRuntime/inference/localEmbeddingProvider';

/** 单次请求最多处理的文本条数（防止误传超大数组拖垮推理 worker） */
const MAX_INPUT_ITEMS = 512;

/** 读取本地知识库模型当前可用状态 */
function readStatus() {
  let status: string = 'error';
  let error = '';
  try {
    status = localEmbeddingDownloadService.getStatus();
    error = localEmbeddingDownloadService.getLastError() ?? '';
  } catch (e) {
    status = 'error';
    error = e instanceof Error ? e.message : String(e);
  }
  return {
    available: status === 'ready',
    status,
    modelId: LOCAL_EMBEDDING_MODEL_ID,
    modelName: LOCAL_EMBEDDING_MODEL_NAME,
    dimensions: LOCAL_EMBEDDING_DIMENSIONS,
    error,
  };
}

/** 构造 OpenAI 风格错误响应 */
function openAiError(
  res: express.Response,
  status: number,
  message: string,
  type = 'invalid_request_error',
): void {
  res.status(status).json({ error: { message, type } });
}

/** 把请求里的 input 归一化成字符串数组 */
function readInputs(body: unknown): string[] | null {
  if (!body || typeof body !== 'object') return null;
  const raw = (body as { input?: unknown }).input;
  if (typeof raw === 'string') {
    return raw.trim() ? [raw] : null;
  }
  if (!Array.isArray(raw)) return null;
  const inputs: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') return null;
    inputs.push(item);
  }
  return inputs.length > 0 ? inputs : null;
}

/**
 * 构建本地知识库模型 HTTP 路由（状态查询 + OpenAI 兼容 models/embeddings）。
 */
export function buildLocalEmbeddingRouter(): express.Router {
  const router = express.Router();

  // 状态查询（沿用 nodeServer RPC 的 { success, data } 信封，SA 前端直接读取）
  router.post('/status', (_req, res) => {
    res.json({ success: true, data: readStatus() });
  });

  // OpenAI 兼容模型列表
  router.get('/v1/models', (_req, res) => {
    res.json({
      object: 'list',
      data: [
        {
          id: LOCAL_EMBEDDING_MODEL_ID,
          object: 'model',
          created: 0,
          owned_by: 'ide-local',
          display_name: LOCAL_EMBEDDING_MODEL_NAME,
        },
      ],
    });
  });

  // OpenAI 兼容 embeddings
  router.post('/v1/embeddings', async (req, res) => {
    const status = readStatus();
    if (!status.available) {
      const reason =
        status.status === 'downloading'
          ? 'IDE 本地知识库模型还在下载中，请等下载完成后再试'
          : status.status === 'unsupported'
            ? '当前平台不支持运行 IDE 本地知识库模型'
            : 'IDE 本地知识库模型还没下载，请先在 IDE 设置 → 本地模型里下载';
      openAiError(res, 503, status.error || reason);
      return;
    }
    const inputs = readInputs(req.body);
    if (!inputs) {
      openAiError(res, 400, 'input must be a non-empty string or array of strings');
      return;
    }
    if (inputs.length > MAX_INPUT_ITEMS) {
      openAiError(res, 400, `input supports at most ${MAX_INPUT_ITEMS} items per request`);
      return;
    }
    try {
      const vectors = await embedTexts(inputs);
      const model =
        typeof (req.body as { model?: unknown }).model === 'string' &&
        (req.body as { model: string }).model.trim()
          ? (req.body as { model: string }).model.trim()
          : LOCAL_EMBEDDING_MODEL_ID;
      const tokens = inputs.reduce((sum, text) => sum + text.length, 0);
      res.json({
        object: 'list',
        data: vectors.map((embedding, index) => ({
          object: 'embedding',
          index,
          embedding,
        })),
        model,
        usage: { prompt_tokens: tokens, total_tokens: tokens },
      });
    } catch (e) {
      openAiError(res, 500, e instanceof Error ? e.message : String(e), 'server_error');
    }
  });

  return router;
}
