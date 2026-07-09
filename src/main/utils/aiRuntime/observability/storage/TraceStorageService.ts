// info TraceStorageService — trace 持久化服务（TraceStore 接口 + NDJSON 持久化 + 历史合并）
// info dev-only 激活；traceRootDir 由构造参数注入；纯辅助函数已拆分至同目录辅助模块
// info 对齐 cherry-studio storage/TraceStorageService.ts（去掉 DI/IPC，改为普通类）

import { aiLogger } from '../../../logger';
import { SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { convertSpanToSpanEntity } from '../traceCore/core/spanConvert';
import type { TraceStore } from '../traceCore/core/traceStore';
import type { Attributes, AttributeValue, SpanEntity } from '../traceCore/types/config';
import { TraceSpanStore } from './TraceSpanStore';
import { mergeSpansById } from './spanMerger';
import { getHistoryData } from './traceHistoryReader';
import { cleanTraceDir, writeTraceFile } from './traceFileWriter';

export class TraceStorageService implements TraceStore {
  // info 内存 span 存储
  private readonly store = new TraceSpanStore();

  // info 是否已激活（dev-only）
  private activated = false;

  // info Y13 修复：inflight flushTrace Promise 按 (topicId:traceId) 索引，并发复用避免竞态
  private readonly inflightFlushes = new Map<string, Promise<void>>();

  constructor(private readonly traceRootDir: string) {}

  // info 查询是否已激活
  isActivated(): boolean {
    return this.activated;
  }

  // info 设置激活状态 — 停用时清空内存
  setActivated(activated: boolean): void {
    this.activated = activated;
    if (!activated) this.store.clear();
  }

  // info TraceStore: 创建 span（OTel SDK 路径 — CacheBatchSpanProcessor.onStart 调用）
  createSpan: (span: ReadableSpan) => void = (span: ReadableSpan) => {
    if (!this.activated) return;
    const spanEntity = convertSpanToSpanEntity(span);
    spanEntity.isEnd = false;
    this.applyTraceMeta(spanEntity);
    this.store.setSpan(spanEntity);
    this.updateModelName(spanEntity);
  };

  // info TraceStore: 结束 span（OTel SDK 路径 — CacheBatchSpanProcessor.onEnd 调用）
  endSpan: (span: ReadableSpan) => void = (span: ReadableSpan) => {
    if (!this.activated) return;
    const spanId = span.spanContext().spanId;
    const spanEntity = this.store.getSpan(spanId);
    if (!spanEntity) {
      // info 缺失意味着 start span 被驱逐或未记录（flush 竞态）— 捕获的 end 状态会静默丢失
      aiLogger.warn('[TraceStorageService] endSpan: span 未找到', { spanId });
      return;
    }
    this.applyTraceMeta(spanEntity);
    spanEntity.endTime = span.endTime ? span.endTime[0] * 1e3 + Math.floor(span.endTime[1] / 1e6) : null;
    spanEntity.status = SpanStatusCode[span.status.code];
    spanEntity.attributes = span.attributes ? ({ ...span.attributes } as Attributes) : {};
    spanEntity.events = span.events;
    spanEntity.links = span.links;
    spanEntity.isEnd = true;
    this.updateModelName(spanEntity);
    this.store.setSpan(spanEntity);
  };

  // info TraceStore: 清空所有 span
  clear: () => void = () => {
    this.store.clear();
  };

  // info 清空本地数据 — 内存 + 磁盘文件
  async cleanLocalData(): Promise<void> {
    this.store.clear();
    await cleanTraceDir(this.traceRootDir);
  }

  // info 持久化 topic 下的所有 trace 到磁盘
  async saveSpans(topicId: string): Promise<void> {
    if (!this.activated) return;
    const traceIds = this.store.getTraceIdsByTopic(topicId);
    for (const traceId of traceIds) {
      await this.flushTrace(topicId, traceId);
    }
  }

  // info 设置 traceId 与 topicId 的关联
  setTopicId(traceId: string, topicId: string): void {
    if (!this.activated) return;
    this.store.registerTraceMeta(traceId, { topicId });
  }

  // info 保存 SpanEntity（AdapterTracer patch span.end 路径调用；新增走 addEntity 等价逻辑）
  saveEntity(entity: SpanEntity): void {
    if (!this.activated) return;
    this.applyTraceMeta(entity);
    if (this.store.getSpan(entity.id)) {
      // info 更新路径：updateEntity 内部用合并后的 savedEntity 调用 updateModelName
      // info Y8 修复延伸：避免用原始 entity 覆盖 updateEntity 合并的 savedEntity
      this.updateEntity(entity);
    } else {
      // info 新增路径：再次应用 meta 后直接写入 store（与原 addEntity 行为一致）
      this.applyTraceMeta(entity);
      this.store.setSpan(entity);
      // info 新增路径用 entity 调用 updateModelName（entity 即最终值）
      this.updateModelName(entity);
    }
  }

  // info 获取 trace 所有 span — 合并磁盘历史 + 内存实时（实时优先覆盖历史）
  async getSpans(topicId: string, traceId: string): Promise<SpanEntity[]> {
    const live = this.store.getSpans({ topicId, traceId });
    const history = await getHistoryData(this.traceRootDir, topicId, traceId);
    return mergeSpansById(history, live);
  }

  // info 应用 trace 元信息 — 从 attributes/span 继承 topicId/modelName
  private applyTraceMeta(entity: SpanEntity): void {
    const meta = this.store.getTraceMeta(entity.traceId);
    const topicId = entity.topicId ?? meta?.topicId ?? this.getStringAttribute(entity, 'trace.topicId');
    const modelName =
      entity.modelName ??
      this.getStringAttribute(entity, 'trace.modelName') ??
      this.getStringAttribute(entity, 'modelName') ??
      (entity.parentId ? this.store.getSpan(entity.parentId)?.modelName : undefined) ??
      meta?.modelName;
    entity.topicId = topicId;
    entity.modelName = modelName;
    if (entity.traceId && (topicId || modelName)) {
      this.store.registerTraceMeta(entity.traceId, { topicId, modelName });
    }
  }

  // info 从 entity.attributes 读取字符串属性
  private getStringAttribute(entity: SpanEntity, key: string): string | undefined {
    const value = entity.attributes?.[key];
    return value === undefined || value === null ? undefined : value.toString();
  }

  // info 更新 entity 的 modelName — 从 attributes 或父 span 继承
  private updateModelName(entity: SpanEntity): void {
    let modelName = entity.modelName || entity.attributes?.modelName?.toString();
    if (!modelName && entity.parentId) {
      modelName = this.store.getSpan(entity.parentId)?.modelName;
    }
    entity.modelName = modelName;
    this.applyTraceMeta(entity);
    this.store.setSpan(entity);
  }

  // info 更新已有 entity — 合并属性，其余字段 last-wins
  // info Y8 修复：undefined 字段跳过赋值避免覆盖必填字段；用 `as unknown as Record` 降级为可变字典
  // info Y8 修复延伸：updateModelName 用合并后的 savedEntity 调用，避免覆盖合并结果
  private updateEntity(entity: SpanEntity): void {
    this.applyTraceMeta(entity);
    const savedEntity = this.store.getSpan(entity.id);
    if (!savedEntity) return;
    const incoming = entity as unknown as Record<string, unknown>;
    const target = savedEntity as unknown as Record<string, unknown>;
    Object.keys(incoming).forEach((key) => {
      const value = incoming[key];
      // info Y8 修复：undefined 字段跳过赋值，避免覆盖必填字段（id/name/parentId 等）
      if (value === undefined) {
        return;
      }
      if (key === 'attributes') {
        this.mergeAttributes(savedEntity, value);
      } else {
        target[key] = value;
      }
    });
    this.applyTraceMeta(savedEntity);
    // info 用合并后的 savedEntity 调用 updateModelName（内部会 store.setSpan）
    this.updateModelName(savedEntity);
  }

  // info 合并 attributes — 对象深合并，{ 开头的字符串尝试 JSON 解析
  private mergeAttributes(savedEntity: SpanEntity, value: unknown): void {
    const savedAttrs = savedEntity.attributes || {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      savedEntity.attributes = value as Attributes;
      return;
    }
    Object.keys(value).forEach((attrKey) => {
      const rawValue = (value as Record<string, AttributeValue>)[attrKey];
      // info {- 开头的字符串不保证是有效 JSON — 解析失败时回退原值
      let jsonData: unknown = rawValue;
      if (typeof rawValue === 'string' && rawValue.startsWith('{')) {
        try {
          jsonData = JSON.parse(rawValue);
        } catch {
          jsonData = rawValue;
        }
      }
      if (
        savedAttrs[attrKey] !== undefined &&
        typeof jsonData === 'object' &&
        jsonData !== null &&
        typeof savedAttrs[attrKey] === 'object' &&
        savedAttrs[attrKey] !== null
      ) {
        savedAttrs[attrKey] = { ...savedAttrs[attrKey], ...jsonData } as AttributeValue;
      } else {
        savedAttrs[attrKey] = rawValue;
      }
    });
    savedEntity.attributes = savedAttrs;
  }

  // info flush 单个 trace 到磁盘 — 合并已有历史文件
  // info Y13 修复：并发复用同一 Promise，避免读-合并-写竞态丢失合并结果
  private async flushTrace(topicId: string, traceId: string): Promise<void> {
    const flushKey = `${topicId}:${traceId}`;
    const existing = this.inflightFlushes.get(flushKey);
    if (existing) {
      return existing;
    }
    const doFlush = async (): Promise<void> => {
      const spans = this.store.getSpans({ topicId, traceId });
      if (spans.length === 0) return;
      // info 容器 trace 跨多个 turn 写同一文件 — 累积而非覆盖
      const history = await getHistoryData(this.traceRootDir, topicId, traceId);
      await writeTraceFile({
        traceRootDir: this.traceRootDir,
        spans: mergeSpansById(history, spans),
        topicId,
        traceId
      });
      // info 仅清除已写入的 span — 未注册 topicId 的 span 保留待下次 flush
      this.store.clearSpans(spans.map((span) => span.id));
    };
    const promise = doFlush().finally(() => {
      this.inflightFlushes.delete(flushKey);
    });
    this.inflightFlushes.set(flushKey, promise);
    return promise;
  }
}
