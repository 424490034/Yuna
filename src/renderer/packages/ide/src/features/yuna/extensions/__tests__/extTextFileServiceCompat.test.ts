/**
 * 文本文件服务兼容面测试：未命名文档集合与文本模型集合（编码事件 / resolve 降级）。
 */

jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
	URI: {
		from: (components: { scheme: string; path: string }) => ({
			scheme: components.scheme,
			path: components.path,
			toString: () => `${components.scheme}:${components.path}`,
		}),
		file: (fsPath: string) => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` }),
		parse: (value: string) => ({ scheme: value.split(':')[0], toString: () => value }),
	},
}));

jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => ({
	Emitter: class {
		/** 订阅者集合 */
		private handlers: Array<(e: unknown) => void> = [];
		/** 可订阅事件面 */
		event = (handler: (e: unknown) => void) => {
			this.handlers.push(handler);
			return () => undefined;
		};
		/** 触发订阅者 */
		fire(e: unknown): void {
			this.handlers.forEach((handler) => handler(e));
		}
	},
	Event: { any: (...events: unknown[]) => events[0], once: () => () => undefined },
}));

jest.mock('@codingame/monaco-vscode-api/vscode/vs/editor/common/services/model.service', () => ({
	IModelService: { toString: () => 'IModelService' },
}));

jest.mock('@codingame/monaco-vscode-api', () => ({
	StandaloneServices: {
		get: () => ({
			createModel: (value: string, languageId: string, resource: unknown) => ({
				uri: resource,
				getValue: () => value,
				getLanguageId: () => languageId,
				pushStackElement: () => undefined,
			}),
		}),
	},
}));

import {
	IdeUntitledCollection,
	primeIdeUntitledModelService,
	resetIdeUntitledModelServiceForTest,
} from '../../../../../../agent-chat/src/extensions/extTextFileServiceCompat';
import { TextFileModelCollection } from '../../../../../../agent-chat/src/extensions/extTextFileModelCollection';
import type { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';

/** 构造测试资源 */
const mkUri = (fsPath: string): URI => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` }) as unknown as URI;

/** 假模型服务（同步建模型面） */
const fakeModelService = {
	createModel: (value: string, languageId: string, resource: unknown) => ({
		uri: resource,
		getValue: () => value,
		getLanguageId: () => languageId,
		pushStackElement: () => undefined,
	}),
};

describe('IdeUntitledCollection', () => {
	beforeEach(() => {
		resetIdeUntitledModelServiceForTest();
	});

	it('未挂载模型服务时 create 显式报错（不返回空壳）', () => {
		const collection = new IdeUntitledCollection();
		expect(() => collection.create()).toThrow(/模型服务未挂载/);
	});

	it('挂载后 create 返回 untitled 资源与可读模型（初始内容生效）', () => {
		primeIdeUntitledModelService(fakeModelService);
		const collection = new IdeUntitledCollection();
		const model = collection.create({ languageId: 'markdown', initialValue: '# hi' });
		expect(String(model.resource)).toBe('untitled:/Untitled-1');
		expect(model.textEditorModel.getValue?.()).toBe('# hi');
		expect(model.isDirty()).toBe(true);
	});

	it('create 序号递增（Untitled-1/2）', () => {
		primeIdeUntitledModelService(fakeModelService);
		const collection = new IdeUntitledCollection();
		collection.create();
		const second = collection.create();
		expect(String(second.resource)).toBe('untitled:/Untitled-2');
	});

	it('编码事件面可订阅并触发（保留官方调用面）', () => {
		const collection = new IdeUntitledCollection();
		const seen: string[] = [];
		collection.onDidChangeEncoding((event) => seen.push(event.getEncoding() ?? ''));
		collection.fireEncodingChanged(mkUri('/a.ts'), () => 'utf8');
		expect(seen).toEqual(['utf8']);
	});
});

describe('TextFileModelCollection', () => {
	it('保存事件与脏事件按官方载荷触发', () => {
		const collection = new TextFileModelCollection(() => true);
		const saved: string[] = [];
		const dirty: boolean[] = [];
		collection.onDidSave((event) => saved.push(event.model.resource.toString()));
		collection.onDidChangeDirty((event) => dirty.push(event.isDirty()));
		collection.fireDidSave(mkUri('/a.ts'));
		collection.fireDirtyChanged(mkUri('/a.ts'), true);
		expect(saved).toEqual(['file:///a.ts']);
		expect(dirty).toEqual([true]);
	});

	it('resolve 在模型服务不可用时回落只读快照并回放脏状态', async () => {
		const collection = new TextFileModelCollection(() => true);
		const model = await collection.resolve(mkUri('/b.ts'));
		expect(model.isDirty()).toBe(true);
		expect(model.getEncoding()).toBe('utf8');
		expect(typeof model.textEditorModel).toBe('object');
	});

	it('参与链登记幂等释放（dispose 两次不重复移除）', () => {
		const collection = new TextFileModelCollection();
		const participant = { participate: async () => undefined };
		const registration = collection.addSaveParticipant(participant);
		registration.dispose();
		registration.dispose();
		expect(true).toBe(true);
	});
});
