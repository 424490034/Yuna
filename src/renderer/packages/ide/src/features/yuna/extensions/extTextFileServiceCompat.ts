/**
 * 扩展宿主文本文件服务兼容面：官方未命名文档集合（files.untitled）的最小真实实现。
 *
 * 官方消费方（37.3.3 编译产物 mainThreadDocuments）：
 * - 构造订阅 untitled.onDidChangeEncoding；
 * - $tryCreateDocument / $tryOpenDocument(untitled:) 调 untitled.create({languageId, initialValue, encoding})
 *   随后经 ITextModelService.createModelReference(resource) 取真实模型。
 */

import { Emitter, Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import {
	createReadonlyTextModel,
	type IdeTextEditorModelLike,
} from '../utils/saveParticipantChain';

/** 未命名文档创建选项（官方 IUntitledTextEditorModel 创建入参最小面） */
export interface UntitledCreateOptions {
	/** 关联资源（官方用于命名提示；本仓沿用 untitled scheme） */
	associatedResource?: URI;
	/** 语言 id */
	languageId?: string;
	/** 初始内容 */
	initialValue?: string;
	/** 编码（本仓不做编码切换，仅保留调用面） */
	encoding?: string;
}

/** 未命名文档模型面（官方消费 resource / isDirty / onDidRevert / setEncoding） */
export interface IdeUntitledModelLike {
	/** 资源标识（untitled scheme） */
	resource: URI;
	/** monaco 文本模型 */
	textEditorModel: IdeTextEditorModelLike;
	/** 是否脏（未命名文档恒脏） */
	isDirty(): boolean;
	/** 撤销到磁盘（官方回调集合清理；本仓不触发） */
	onDidRevert: Event<void>;
	/** 编码写入（保留官方调用面） */
	setEncoding(encoding: string, mode?: unknown): Promise<void>;
}

/** 模型服务创建面（官方 IModelService.createModel 同步创建） */
interface ModelServiceCreateLike {
	createModel(value: string, languageId: string, resource?: URI): IdeTextEditorModelLike;
}

/** 已挂载的模型服务（initialize 成功后由宿主注入；未挂载时未命名文档不可用） */
let primedModelService: ModelServiceCreateLike | null = null;

/**
 * 挂载模型服务（扩展宿主 initialize 成功后由宿主调用；同步引用供 untitled.create 使用）。
 * 入参形状不符时忽略并告警，保持扩展宿主可用。
 */
export function primeIdeUntitledModelService(service: unknown): void {
	const candidate = service as ModelServiceCreateLike | null;
	if (!candidate || typeof candidate.createModel !== 'function') {
		console.warn('[ext-textfile] 模型服务形状不符，未命名文档创建将不可用');
		primedModelService = null;
		return;
	}
	primedModelService = candidate;
}

/** 复位挂载状态（测试场景） */
export function resetIdeUntitledModelServiceForTest(): void {
	primedModelService = null;
}

/** 编码变更事件载荷（官方监听按 m.resource / m.getEncoding() 读取） */
export interface UntitledEncodingEvent { resource: URI; getEncoding(): string | undefined }

/** 未命名文档集合（官方 files.untitled 落点） */
export class IdeUntitledCollection {
	private readonly encodingEmitter = new Emitter<UntitledEncodingEvent>();
	// 序号用于命名 Untitled-N（官方未命名计数器语义）
	private seq = 0;

	/** 官方顾客订阅的编码变更事件 */
	readonly onDidChangeEncoding: Event<UntitledEncodingEvent> = this.encodingEmitter.event;

	/** 创建未命名文档模型（同步建模型，保证随后 createModelReference 可取到） */
	create(options: UntitledCreateOptions = {}): IdeUntitledModelLike {
		const resource = URI.from({ scheme: 'untitled', path: `/Untitled-${++this.seq}` });
		const service = primedModelService;
		if (!service) {
			// 模型服务未挂载属集成时序错误：显式报错，避免返回无法被引用解析的空壳
			throw new Error('[ext-textfile] 模型服务未挂载，无法创建未命名文档');
		}
		const textEditorModel = service.createModel(
			options.initialValue ?? '',
			options.languageId ?? 'plaintext',
			resource,
		);
		const revertEmitter = new Emitter<void>();
		return {
			resource,
			textEditorModel,
			isDirty: () => true,
			onDidRevert: revertEmitter.event,
			setEncoding: async () => undefined,
		};
	}

	/** 触发编码变更事件（本仓保留事件面） */
	fireEncodingChanged(resource: URI, getEncoding: () => string | undefined): void {
		this.encodingEmitter.fire({ resource, getEncoding });
	}
}

/** 兼容面兜底快照（模型服务不可用时的只读占位，满足官方非空约束） */
export function untitledFallbackModel(): IdeTextEditorModelLike {
	return createReadonlyTextModel();
}
