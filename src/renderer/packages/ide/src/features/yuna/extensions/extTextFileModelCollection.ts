/**
 * 扩展宿主文本文件模型集合：官方 ITextFileEditorModelManager 的最小事件与参与链面。
 *
 * 官方消费方（37.3.3 编译产物）：
 * - mainThreadDocuments 构造订阅 files.onDidSave / onDidChangeDirty / onDidChangeEncoding，
 *   并在 $tryShowTextDocument 的 encoding 分支调用 files.resolve；
 * - mainThreadSaveParticipant 构造期调用 files.addSaveParticipant；
 * - 写盘前执行参与链（顺序 await / 单错隔离 / 1500ms 熔断）。
 */

import { Emitter, Event } from '@codingame/monaco-vscode-api/vscode/vs/base/common/event';
import { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import {
	createReadonlyTextModel,
	runSaveParticipantChain,
	SAVE_PARTICIPANT_TIMEOUT_MS,
	type IdeModelServiceLike,
	type IdeSaveContextLike,
	type IdeSaveModelLike,
	type SaveParticipantLike,
	type SaveParticipantProgress,
	type SaveParticipantToken,
} from '../utils/saveParticipantChain';

/** files 保存事件载荷 */
export interface TextFileModelDidSaveEvent { model: { resource: URI } }

/** files 脏事件载荷（官方监听按 m.isDirty() 读取） */
export interface TextFileModelDidChangeDirtyEvent { resource: URI; isDirty(): boolean }

/** 编码变更事件载荷（官方监听按 m.resource / m.getEncoding() 读取） */
export interface TextFileModelEncodingEvent { resource: URI; getEncoding(): string | undefined }

/** files.resolve 返回的模型最小面（编码分支消费 isDirty/setEncoding） */
export interface ResolvedTextFileModel {
	/** 资源标识 */
	resource: URI;
	/** monaco 文本模型（无模型时为空只读快照） */
	textEditorModel: ReturnType<typeof createReadonlyTextModel>;
	/** 是否脏（由脏快照回放） */
	isDirty(): boolean;
	/** 编码写入（本仓不做编码切换，保留官方调用面） */
	setEncoding(encoding: string, mode?: unknown): Promise<void>;
	/** 当前编码 */
	getEncoding(): string | undefined;
}

/** 解析官方模型服务（同步；服务集合就绪后可用，失败返回 null） */
export async function resolveModelServiceSync(): Promise<IdeModelServiceLike | null> {
	try {
		const { StandaloneServices } = await import('@codingame/monaco-vscode-api');
		const { IModelService } = await import('@codingame/monaco-vscode-api/vscode/vs/editor/common/services/model.service');
		return StandaloneServices.get(IModelService) as unknown as IdeModelServiceLike;
	} catch {
		return null;
	}
}

/** 文本文件模型集合（事件源 + 参与链 + 解析面） */
export class TextFileModelCollection {
	private readonly onDidSaveEmitter = new Emitter<TextFileModelDidSaveEvent>();
	private readonly onDidChangeDirtyEmitter = new Emitter<TextFileModelDidChangeDirtyEvent>();
	private readonly onDidChangeEncodingEmitter = new Emitter<TextFileModelEncodingEvent>();
	private readonly saveParticipants: SaveParticipantLike<IdeSaveModelLike, IdeSaveContextLike>[] = [];

	/** 官方顾客订阅的保存事件 */
	readonly onDidSave: Event<TextFileModelDidSaveEvent> = this.onDidSaveEmitter.event;
	/** 官方顾客订阅的脏状态事件 */
	readonly onDidChangeDirty: Event<TextFileModelDidChangeDirtyEvent> = this.onDidChangeDirtyEmitter.event;
	/** 官方顾客订阅的编码变更事件（本仓不做编码切换，事件面保留） */
	readonly onDidChangeEncoding: Event<TextFileModelEncodingEvent> = this.onDidChangeEncodingEmitter.event;

	/** 脏状态查询注入（由服务桥提供，resolve 等路径回放） */
	constructor(private readonly isDirty: (resource: URI) => boolean = () => false) {}

	/** 登记参与者（按序追加，dispose 幂等移除，LinkedList 语义） */
	addSaveParticipant(participant: SaveParticipantLike<IdeSaveModelLike, IdeSaveContextLike>): { dispose(): void } {
		this.saveParticipants.push(participant);
		let removed = false;
		return {
			dispose: () => {
				if (removed) {
					return;
				}
				removed = true;
				const index = this.saveParticipants.indexOf(participant);
				if (index >= 0) {
					this.saveParticipants.splice(index, 1);
				}
			},
		};
	}

	/** 执行参与链（顺序 await / 单错隔离 / 1500ms 熔断后继续保存） */
	async runSaveParticipants(
		model: IdeSaveModelLike,
		context: IdeSaveContextLike,
		progress: SaveParticipantProgress,
		token: SaveParticipantToken,
	): Promise<void> {
		if (this.saveParticipants.length === 0) {
			return;
		}
		// 官方语义：参与前后各压一次撤销栈（参与者改写可整体撤销）
		model.textEditorModel.pushStackElement?.();
		await runSaveParticipantChain({
			participants: this.saveParticipants.slice(),
			model,
			context,
			progress,
			token,
			timeoutMs: SAVE_PARTICIPANT_TIMEOUT_MS,
			reportError: (error) => console.warn('[ext-save] 保存参与者异常已隔离:', error),
		});
		model.textEditorModel.pushStackElement?.();
	}

	/** 触发保存事件（IDE 保存成功回调调用） */
	fireDidSave(resource: URI): void {
		this.onDidSaveEmitter.fire({ model: { resource } });
	}

	/** 触发脏状态事件（IDE 脏点变化时调用；载荷按官方 model.isDirty() 形状） */
	fireDirtyChanged(resource: URI, isDirty: boolean): void {
		this.onDidChangeDirtyEmitter.fire({ resource, isDirty: () => isDirty });
	}

	/** 触发编码变更事件（本仓保留事件面，供未来编码切换接线） */
	fireEncodingChanged(resource: URI, getEncoding: () => string | undefined): void {
		this.onDidChangeEncodingEmitter.fire({ resource, getEncoding });
	}

	/** 解析文本文件模型（官方仅在 encoding 选项分支调用；本仓返回最小可消费面） */
	async resolve(resource: URI, _options?: { encoding?: string; reason?: number }): Promise<ResolvedTextFileModel> {
		let textEditorModel: ReturnType<typeof createReadonlyTextModel> | null = null;
		try {
			const modelService = await resolveModelServiceSync();
			textEditorModel = modelService?.getModel?.(resource) ?? null;
		} catch {
			// 模型服务形状不符时回落只读快照（不阻断官方 encoding 分支）
			textEditorModel = null;
		}
		return {
			resource,
			textEditorModel: textEditorModel ?? createReadonlyTextModel(),
			isDirty: () => this.isDirty(resource),
			setEncoding: async () => undefined,
			getEncoding: () => 'utf8',
		};
	}
}
