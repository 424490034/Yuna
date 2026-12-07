// info Harness 工作台窗口单测：全局单例复用、页面入口指向 harness.html、关闭后可重建

/** 记录最近一次创建窗口的加载地址 */
const loadedUrls: string[] = [];

/** 假窗口一次性事件回调表 */
type Listener = () => void;

/** 建一个满足窗口工厂调用面的假 BrowserWindow */
class FakeBrowserWindow {
	/** 加载过的地址（仅记最后一条便于断言） */
	loaded = '';

	/** 窗口是否被销毁 */
	destroyed = false;

	/** 各事件回调（按事件名分组） */
	private listeners = new Map<string, Listener[]>();

	/** 渲染层通道桩 */
	webContents = {
		id: 1,
		send: jest.fn(),
		on: jest.fn(),
		once: jest.fn(),
		setWindowOpenHandler: jest.fn(),
		toggleDevTools: jest.fn(),
	};

	constructor(public readonly options: Record<string, unknown>) {}

	/** 记录加载地址（真实环境中会触发 did-finish-load） */
	loadURL(url: string): void {
		this.loaded = url;
		loadedUrls.push(url);
	}

	/** 注册一次性事件 */
	once(event: string, cb: Listener): void {
		const list = this.listeners.get(event) ?? [];
		list.push(cb);
		this.listeners.set(event, list);
	}

	/** 注册周期事件（resize/move 等，本测试不使用） */
	on(event: string, cb: Listener): void {
		this.once(event, cb);
	}

	/** 触发事件（用于模拟 ready-to-show / closed） */
	emit(event: string): void {
		for (const cb of this.listeners.get(event) ?? []) {
			cb();
		}
	}

	/** 是否已销毁 */
	isDestroyed(): boolean {
		return this.destroyed;
	}

	/** 关闭窗口 */
	close(): void {
		this.destroyed = true;
		this.emit('closed');
	}

	/** 聚焦相关空实现 */
	show(): void {}

	/** 聚焦相关空实现 */
	focus(): void {}

	/** 最小化判定（恒为否） */
	isMinimized(): boolean {
		return false;
	}

	/** 还原窗口 */
	restore(): void {}

	/** 最大化判定（恒为否） */
	isMaximized(): boolean {
		return false;
	}

	/** 最大化 */
	maximize(): void {}

	/** 取消最大化 */
	unmaximize(): void {}

	/** 边界读取 */
	getBounds(): { x: number; y: number; width: number; height: number } {
		return { x: 0, y: 0, width: 1200, height: 800 };
	}

	/** 边界写入 */
	setBounds(): void {}

	/** 托盘角标（未使用） */
	setOverlayIcon(): void {}
}

// info electron 只保留窗口工厂需要的最小面
jest.mock('electron', () => ({
	BrowserWindow: FakeBrowserWindow,
	dialog: {},
	shell: { openExternal: jest.fn() },
	nativeTheme: { shouldUseDarkColors: true },
	systemPreferences: { askForMediaAccess: jest.fn() },
	screen: {
		getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 1000 } }),
	},
}));

// info 避开主进程入口的真实初始化
jest.mock('../../../../main', () => ({ PreloadPath: '/tmp/preload.js' }));

// info 固定运行环境常量（生产态：地址应为 file:// 下的 harness.html）
jest.mock('../../../../config/config', () => ({ appPath: '/tmp/app', isDevelopment: false }));

// info IPC 通道常量
jest.mock('../../../../consts', () => ({
	IpcMainKey: { IdeWindowOpenParams: 'ide-window-open-params' },
}));

// info 窗口根登记不参与本测试断言
jest.mock('../../../nodeServer/server/ideAsync/workspaceWindowRoots', () => ({
	markPlatformWindow: jest.fn(),
	unmarkPlatformWindow: jest.fn(),
	registerWindowRoot: jest.fn(),
	readIdeRootForWindow: jest.fn(() => null),
	readInheritedWorkspaceSeed: jest.fn(() => null),
	readWindowRootEntry: jest.fn(() => null),
	unregisterWindowRoot: jest.fn(),
}));

// info 工作区快照仅需满足宿主登记调用
jest.mock('../../../nodeServer/server/ideAsync/workspaceSnapshot', () => ({
	folderIdentityOf: jest.fn(),
	isUntitledConfigPath: jest.fn(() => false),
	readWorkspaceSnapshotV2: jest.fn(() => ({ root: null })),
	resolveStartupConfigPath: jest.fn(() => null),
	settleStartupUntitledSeedSync: jest.fn(),
	workspaceFileIdentityOf: jest.fn(),
	writeWorkspaceSnapshotV2: jest.fn(),
}));

// info 工作区文件扩展名常量
jest.mock('../../../nodeServer/server/ideAsync/workspaceFileCore', () => ({
	WORKSPACE_FILE_EXT: '.yuna-workspace',
}));

// info 上次布局偏好记录（断言窗口工厂的聚焦/关闭接线）
jest.mock('../lastLayoutPreference', () => ({
	recordLastLayoutMode: jest.fn(),
}));

describe('Harness 工作台窗口', () => {
	/** 当前用例的窗口工厂模块 */
	let yuna: typeof import('../yunaAppWindow');

	beforeEach(async () => {
		jest.resetModules();
		loadedUrls.length = 0;
		(jest.requireMock('../lastLayoutPreference') as {
			recordLastLayoutMode: jest.Mock;
		}).recordLastLayoutMode.mockReset();
		yuna = await import('../yunaAppWindow');
	});

	it('首次打开创建窗口，页面入口为 harness.html 且 surface=harness', () => {
		const result = yuna.openYunaHarnessWindow();

		expect(result).toBe('created');
		expect(loadedUrls).toHaveLength(1);
		const url = new URL(loadedUrls[0]);
		// info 生产态从渲染产物目录加载独立轻量入口
		expect(url.pathname.endsWith('/packages/ide/harness.html')).toBe(true);
		expect(url.searchParams.get('surface')).toBe('harness');
		expect(url.searchParams.get('yunaWinId')).toBeTruthy();
	});

	it('再次打开复用同窗口（全局单例），不重复建窗', () => {
		expect(yuna.openYunaHarnessWindow()).toBe('created');
		expect(yuna.openYunaHarnessWindow()).toBe('focused');
		expect(yuna.openYunaHarnessWindow()).toBe('focused');
		// info 只创建过一次
		expect(loadedUrls).toHaveLength(1);
	});

	it('窗口关闭后再次打开可重建', () => {
		expect(yuna.openYunaHarnessWindow()).toBe('created');
		const firstId = new URL(loadedUrls[0]).searchParams.get('yunaWinId') ?? '';

		// info 模拟用户关闭窗口：从注册表取出唯一 harness 窗口并触发关闭
		const target = yuna.getYunaWindowById(firstId) as unknown as FakeBrowserWindow | null;
		expect(target).not.toBeNull();
		target?.close();
		expect(yuna.getYunaWindowById(firstId)).toBeNull();

		expect(yuna.openYunaHarnessWindow()).toBe('created');
		expect(loadedUrls).toHaveLength(2);
	});

	it('宿主窗口存在时归其名下，不存在时以自身为宿主', () => {
		// info 未登记调用方：自成一档
		yuna.openYunaHarnessWindow({ hostYunaWinId: 'not-registered' });
		const ownId = new URL(loadedUrls[0]).searchParams.get('yunaWinId') ?? '';
		expect(yuna.resolveYunaWindowHostId(ownId)).toBe(ownId);
	});

	it('独立 Editor 窗口聚焦时记录上次布局', () => {
		// info 新建独立 Editor 窗口
		expect(yuna.newAsyncEditorWindow('host-layout')).toBe('created');
		const editorId = new URL(loadedUrls[0]).searchParams.get('yunaWinId') ?? '';
		const target = yuna.getYunaWindowById(editorId) as unknown as FakeBrowserWindow;
		const tracker = jest.requireMock('../lastLayoutPreference') as {
			recordLastLayoutMode: jest.Mock;
		};

		// info 聚焦记录 editor，system 启动窗口才能恢复
		target.emit('focus');

		expect(tracker.recordLastLayoutMode).toHaveBeenCalledWith('editor');
		expect(tracker.recordLastLayoutMode).toHaveBeenCalledTimes(1);
	});
});
