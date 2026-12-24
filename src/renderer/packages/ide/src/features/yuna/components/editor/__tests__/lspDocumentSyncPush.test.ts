/**
 * lspDocumentSync 诊断推送单测：主进程推送 → Monaco markers 实时落地的可观测行为。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../../../../../../agent-chat/src/types/yunaShell';
import type { YunaFolder } from '../../../../../../../agent-chat/src/utils/workspaceFolders';
import { attachDocumentSync, detachDocumentSync } from '../lspDocumentSync';

/** 测试工作区 folder（主根） */
const FOLDERS: YunaFolder[] = [{ rootKey: 'main', absPath: 'd:/ws', name: 'ws', exists: true } as YunaFolder];

/** 构造推送订阅环境：捕获订阅回调与 markers 写入 */
function createHarness() {
	const markersByOwner = new Map<string, unknown[]>();
	let diagnosticsListener: ((payload: unknown) => void) | null = null;
	const model = {
		uri: { toString: () => 'file:///d:/ws/err.py' },
		getLanguageId: () => 'python',
		getValue: () => 'x = 1',
		isDisposed: () => false,
		onDidChangeContent: () => ({ dispose: () => undefined }),
	};
	const monaco = {
		editor: {
			onDidCreateModel: () => ({ dispose: () => undefined }),
			onWillDisposeModel: () => ({ dispose: () => undefined }),
			getModels: () => [model],
			setModelMarkers: (target: unknown, owner: string, markers: unknown[]) => {
				markersByOwner.set(owner, markers);
			},
		},
		MarkerSeverity: { Error: 8, Warning: 4, Info: 2 },
	};
	const shell = {
		invoke: async () => ({ ok: true }),
		subscribeLspDiagnostics: (listener: (payload: unknown) => void) => {
			diagnosticsListener = listener;
			return () => {
				diagnosticsListener = null;
			};
		},
	} as unknown as YunaShellAPI;
	return {
		monaco: monaco as unknown as typeof Monaco,
		shell,
		model,
		markersByOwner,
		push: (payload: unknown) => diagnosticsListener?.(payload),
	};
}

/** 组装挂接参数 */
function buildContext(harness: ReturnType<typeof createHarness>) {
	return {
		shell: harness.shell,
		monaco: harness.monaco,
		getWorkspaceRoot: () => 'd:/ws',
		getFolders: () => FOLDERS,
	};
}

describe('lspDocumentSync 诊断推送', () => {
	afterEach(() => {
		detachDocumentSync();
	});

	it('推送诊断实时写入 ide-lsp markers（坐标对齐与严重级别换算）', () => {
		const harness = createHarness();
		attachDocumentSync(buildContext(harness));
		harness.push({
			uri: 'file:///d:/ws/err.py',
			diagnostics: [{ line: 1, character: 5, endLine: 1, endCharacter: 9, message: 'boom', severity: 'error' }],
		});
		const markers = harness.markersByOwner.get('ide-lsp') as Array<Record<string, unknown>>;
		expect(markers).toHaveLength(1);
		expect(markers[0]).toMatchObject({
			message: 'boom',
			severity: 8,
			startLineNumber: 1,
			startColumn: 5,
			endLineNumber: 1,
			endColumn: 9,
		});
	});

	it('工作区外文件的推送被丢弃（不写 markers）', () => {
		const harness = createHarness();
		attachDocumentSync(buildContext(harness));
		harness.push({
			uri: 'file:///d:/outside/other.py',
			diagnostics: [{ line: 1, character: 1, endLine: 1, endCharacter: 2, message: 'x' }],
		});
		expect(harness.markersByOwner.get('ide-lsp')).toBeUndefined();
	});

	it('detach 后不再消费推送', () => {
		const harness = createHarness();
		attachDocumentSync(buildContext(harness));
		detachDocumentSync();
		harness.push({
			uri: 'file:///d:/ws/err.py',
			diagnostics: [{ line: 1, character: 1, endLine: 1, endCharacter: 2, message: 'x' }],
		});
		expect(harness.markersByOwner.get('ide-lsp')).toBeUndefined();
	});
});
