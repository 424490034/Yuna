import { BrowserWindow, ipcMain, screen, type WebContents } from 'electron';
import { IpcMainKey } from '../../../consts';
import { PreloadPath, KKDesktopPath } from '../../../main';
import {
  initPetIdeEventBridge,
  pushCurrentWorkState,
  registerPetWindow,
  pushPetSettingsSnapshot,
  setPetWindowsProvider,
} from '../../petDesktop/petIdeEventBridge';
import { getPetSettingsStore } from '../../petDesktop/petSettingsStore';
import {
  initPetMouseGuard,
  resetPetMouseGuardIgnore,
  setPetMouseGuardDragging,
} from '../../petDesktop/petMouseGuard';
import {
  buildPetWindowBounds,
  clampWindowPoint,
  ORB_PET_SIZE,
  petWindowSize,
  planBoardLayout,
  planTasksLayout,
  planChatLayout,
  PET_BOARD_PANEL,
  PET_TASKS_PANEL,
  PET_CHAT_PANEL,
} from './petWindowGeometry';
import type { BoardLayoutPlan, WindowRect, WorkAreaRect } from './petWindowGeometry';
import type { PetDesktopStatus } from './types';
import {
  pushPetDesktopInstances,
  getPetDesktopStateSnapshot,
  type PetInstanceSnapshot,
} from '../../petDesktop/petDesktopStateCache';
import {
  handlePetApiReply,
  PET_API_REPLY_CHANNEL,
  resolvePetApiChannel,
  setPetApiChannelSender,
  setPetApiEventSender,
} from '../../petDesktop/petApiEventBridge';
import { pushPetApiMenuClick } from '../../petDesktop/petApiMenu';
import {
  setPetThemeWindowGetter,
  setPetThemeWindowsProvider,
} from '../../petDesktop/petThemeBridge';
import type { PetInstanceConfig } from '../../petDesktop/petSettingsSchema';

/** 桌宠窗口注册表：petId -> BrowserWindow（一只宠物一个独立窗口） */
const petWindows = new Map<string, BrowserWindow>();

/** 主实例 id（首个桌面可见实例；托盘/对外状态/主题读取基准） */
let primaryPetId: string | null = null;

/** 是否已完成全局 IPC/桥接/守卫初始化（一次性） */
let ioInitialized = false;

/** 每个实例拖动会话（petId -> 光标起点与窗口起点） */
const dragSessions = new Map<
  string,
  { startCursor: { x: number; y: number }; startWindow: WindowRect }
>();

/** 每个实例是否为「跟随式拖动」（鲸鱼娘物理世界拖动：仅锁守卫、窗口由跟随设置；精灵球仍整窗拖动） */
const followDragByPet = new Map<string, boolean>();

/** 每个实例当前本体屏幕坐标（左上角；来自渲染层上报，世界坐标） */
const petScreenPos = new Map<string, { x: number; y: number }>();

/** 每个实例当前本体窗口内坐标（左上角；铺放/面板模式推送给渲染层） */
const petInWindow = new Map<string, { x: number; y: number }>();

/** 每个实例当前面板左上角窗口内坐标（null=宠物模式） */
const petBoard = new Map<string, { x: number; y: number } | null>();

/** 每个实例当前面板种类（null=宠物模式） */
const petPanelKind = new Map<string, 'board' | 'tasks' | 'chat' | null>();

/** 每个实例贴边前窗口边界（贴边唤出恢复） */
const prePeekBounds = new Map<string, WindowRect>();

/** 每实例上次睡眠态（托盘文案刷新判定，仅主实例） */
let lastPrimarySleeping = false;

/** 托盘刷新防抖定时器 */
let trayRefreshTimer: ReturnType<typeof setTimeout> | null = null;

/** 跨窗碰撞站场：petId -> {x,y,vx,vy,size,bottomPad}（世界坐标包围盒） */
const flightStates = new Map<
  string,
  { x: number; y: number; vx: number; vy: number; size: number; bottomPad: number }
>();

/** 碰撞广播节流定时器 */
let flightBroadcastTimer: ReturnType<typeof setTimeout> | null = null;

/** 通知主托盘刷新桌宠菜单（防抖；避免状态上报高频重建托盘） */
const notifyTrayPetStateChanged = (): void => {
  if (trayRefreshTimer) {
    return;
  }
  trayRefreshTimer = setTimeout(() => {
    trayRefreshTimer = null;
    void import('../../tray')
      .then(({ refreshTrayRegister }) => refreshTrayRegister())
      .catch(() => undefined);
  }, 300);
};

/** 取屏幕坐标点所在显示器工作区 */
const workAreaForPoint = (point: { x: number; y: number }): WorkAreaRect =>
  screen.getDisplayNearestPoint(point).workArea;

/** 通过窗口反查 petId */
const findPetIdByWindow = (win: BrowserWindow): string | null => {
  for (const [id, w] of petWindows) {
    if (w === win) {
      return id;
    }
  }
  return null;
};

/** 按发送方 webContents 反查实例窗口（发送方无法解析时回退主实例窗口） */
const resolveSenderPet = (sender?: WebContents): { petId: string; win: BrowserWindow } | null => {
  const fromSender = sender ? BrowserWindow.fromWebContents(sender) : null;
  const win = fromSender && !fromSender.isDestroyed() ? fromSender : getPrimaryWindow();
  if (!win) {
    return null;
  }
  const petId = findPetIdByWindow(win) ?? primaryPetId;
  if (!petId) {
    return null;
  }
  return { petId, win };
};

/** 获取全部桌宠窗口（存活；供穿透守卫/主题/事件广播遍历） */
function getAllPetWindows(): BrowserWindow[] {
  const list: BrowserWindow[] = [];
  for (const win of petWindows.values()) {
    if (!win.isDestroyed()) {
      list.push(win);
    }
  }
  return list;
}

/** 取主实例窗口（primary 缺失时回退首个存活窗口） */
function getPrimaryWindow(): BrowserWindow | null {
  const primary = primaryPetId ? petWindows.get(primaryPetId) : null;
  if (primary && !primary.isDestroyed()) {
    return primary;
  }
  for (const win of petWindows.values()) {
    if (!win.isDestroyed()) {
      return win;
    }
  }
  return null;
}

/** 计算单只实例初始布局：实体小窗 + 本体贴窗口底部居中 */
function buildPetInitialLayout(pet: PetInstanceConfig): {
  window: WindowRect;
  pet: { x: number; y: number };
  petSize: number;
} {
  const { skin, size } = getPetSettingsStore().getSettings();
  /** 当前形态宠物边长（精灵球固定规格，鲸鱼娘取实例尺寸） */
  const petSize = skin === 'orb' ? ORB_PET_SIZE : pet?.size ?? size;
  /** 用户拖拽保存的绝对屏幕坐标（优先；缺失时回退贴角配置） */
  const savedX = pet?.position.screenX;
  const savedY = pet?.position.screenY;
  if (Number.isFinite(savedX) && Number.isFinite(savedY)) {
    const savedWorkArea = workAreaForPoint({ x: Number(savedX), y: Number(savedY) });
    const savedPetX = Math.min(
      Math.max(Number(savedX), savedWorkArea.x),
      savedWorkArea.x + savedWorkArea.width - petSize,
    );
    const savedPetY = Math.min(
      Math.max(Number(savedY), savedWorkArea.y),
      savedWorkArea.y + savedWorkArea.height - petSize,
    );
    const window = buildPetWindowBounds(savedPetX, savedPetY, petSize, savedWorkArea);
    return {
      window,
      pet: { x: Math.round((window.width - petSize) / 2), y: window.height - petSize },
      petSize,
    };
  }
  /** 贴角与边距（实例缺失或字段非法时回默认 top-right/24/100） */
  const corner = pet?.position.corner ?? 'top-right';
  const marginX = Number.isFinite(pet?.position.marginX) ? pet.position.marginX : 24;
  const marginY = Number.isFinite(pet?.position.marginY) ? pet.position.marginY : 100;
  // info 未保存自定义坐标时按主屏贴角铺放
  const workArea = screen.getPrimaryDisplay().workArea;
  /** 贴角换算宠物左上角屏幕坐标（右/下贴角反向扣除宠物尺寸与边距，并夹取工作区内） */
  const petX = Math.min(
    Math.max(
      corner === 'top-left' || corner === 'bottom-left'
        ? workArea.x + marginX
        : workArea.x + workArea.width - petSize - marginX,
      workArea.x,
    ),
    workArea.x + workArea.width - petSize,
  );
  const petY = Math.min(
    Math.max(
      corner === 'top-left' || corner === 'top-right'
        ? workArea.y + marginY
        : workArea.y + workArea.height - petSize - marginY,
      workArea.y,
    ),
    workArea.y + workArea.height - petSize,
  );
  const window = buildPetWindowBounds(petX, petY, petSize, workArea);
  return {
    window,
    pet: { x: Math.round((window.width - petSize) / 2), y: window.height - petSize },
    petSize,
  };
}

/** 构建窗口状态快照（主实例；未创建返回不存在） */
function buildStatus(): PetDesktopStatus {
  const win = getPrimaryWindow();
  if (!win) {
    return { exists: false, visible: false, bounds: null };
  }
  return {
    exists: true,
    visible: win.isVisible(),
    bounds: win.getBounds(),
  };
}

/** 关闭单个实例窗口并清理其状态 */
function closePetWindow(petId: string): void {
  const win = petWindows.get(petId);
  if (win && !win.isDestroyed()) {
    win.close();
  }
  petWindows.delete(petId);
  dragSessions.delete(petId);
  followDragByPet.delete(petId);
  petScreenPos.delete(petId);
  petInWindow.delete(petId);
  petBoard.delete(petId);
  petPanelKind.delete(petId);
  prePeekBounds.delete(petId);
  flightStates.delete(petId);
}

/** 关闭全部桌宠窗口 */
function closeKKDesktopWin(): void {
  for (const petId of [...petWindows.keys()]) {
    closePetWindow(petId);
  }
  primaryPetId = null;
  lastPrimarySleeping = false;
}

/** 屏外世界并集（多显示器工作区外接矩形；碰撞站场/物理世界坐标基准） */
function buildWorldWorkArea(): WorkAreaRect {
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  if (areas.length === 0) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  const minX = Math.min(...areas.map((a) => a.x));
  const minY = Math.min(...areas.map((a) => a.y));
  const maxX = Math.max(...areas.map((a) => a.x + a.width));
  const maxY = Math.max(...areas.map((a) => a.y + a.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** 桌面宠物实例配置列表（仅系统桌面展示的实例；空列表回退首只默认实例） */
function resolveDesktopPetConfigs(): PetInstanceConfig[] {
  const { pets } = getPetSettingsStore().getSettings();
  const desktop = pets.filter((pet) => pet.display === 'desktop' || pet.display === 'both');
  if (desktop.length > 0) {
    return desktop;
  }
  // info 全部隐藏/为空时回退首只实例（保证至少一只桌面宠物存在）
  return pets.length > 0 ? [pets[0]] : [];
}

/** 应用面板布局：窗口切到并集边界并记录宠物/面板坐标，推送渲染层铺放 */
function applyBoardPlan(
  petId: string,
  plan: BoardLayoutPlan,
  kind: 'board' | 'tasks' | 'chat',
): void {
  const win = petWindows.get(petId);
  if (!win || win.isDestroyed()) {
    return;
  }
  win.setBounds(plan.window);
  petInWindow.set(petId, plan.pet);
  petBoard.set(petId, plan.board);
  petPanelKind.set(petId, kind);
  // info 进入面板模式时清理贴边记忆（面板窗口不是宠物窗口，不应被贴边唤出覆盖）
  prePeekBounds.delete(petId);
  pushBoardLayout(petId, plan.board);
}

/** 推送看板布局（null=回到宠物模式，渲染层恢复铺放） */
function pushBoardLayout(petId: string, board: { x: number; y: number } | null): void {
  const win = petWindows.get(petId);
  if (!win || win.isDestroyed()) {
    return;
  }
  void win.webContents.send(IpcMainKey.PetBoardLayout, {
    board,
    pet: petInWindow.get(petId) ?? { x: 0, y: 0 },
  });
}

/** 创建单个实例窗口 */
function createPetWindow(pet: PetInstanceConfig): BrowserWindow {
  const initial = buildPetInitialLayout(pet);
  const win = new BrowserWindow({
    title: 'Yuna 桌面宠物',
    show: false,
    useContentSize: false,
    thickFrame: false,
    opacity: 0,
    movable: true,
    frame: false,
    // info 实体小窗固定尺寸不可手动调整（尺寸由宠物/面板模式驱动）
    resizable: false,
    maximizable: false,
    hasShadow: false,
    transparent: true,
    fullscreenable: false,
    fullscreen: false,
    simpleFullscreen: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    backgroundColor: '#00000000',
    x: initial.window.x,
    y: initial.window.y,
    width: initial.window.width,
    height: initial.window.height,
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: false,
      // info 桌宠窗口长期置顶且可能被遮挡：禁用后台节流，避免视频动画在失焦/遮挡时暂停
      backgroundThrottling: false,
      preload: PreloadPath,
    },
  });

  petWindows.set(pet.id, win);
  petInWindow.set(pet.id, initial.pet);
  petScreenPos.set(pet.id, {
    x: initial.window.x + initial.pet.x,
    y: initial.window.y + initial.pet.y,
  });
  petBoard.set(pet.id, null);
  petPanelKind.set(pet.id, null);

  // info 窗口身份随 URL 下传：渲染层据此只渲染/操作本实例
  win.loadURL(`${KKDesktopPath}?petId=${encodeURIComponent(pet.id)}`);

  // info 初始全穿透（守卫按渲染层上报的交互矩形动态切换；窗口空白区点击落到桌面）
  win.setIgnoreMouseEvents(true);

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) {
      return;
    }
    win.setOpacity(1);
    win.show();
    win.setAlwaysOnTop(true, 'screen-saver');
    // info Windows 下窗口显示后可能重新登记任务栏按钮，显示后再次强制隐藏
    win.setSkipTaskbar(true);
    // info 显示后重申初始穿透，避免 Windows show 重置 ignore 状态后小窗空白区拦截点击
    resetPetMouseGuardIgnore(pet.id);
    // info 首帧推送设置快照与宠物铺放坐标（渲染层按坐标摆放宠物）
    pushPetSettingsSnapshot();
    pushBoardLayout(pet.id, null);
    // info 延迟补发当前工作态：ready-to-show 时渲染层事件订阅可能尚未建立
    setTimeout(() => {
      pushCurrentWorkState();
    }, 1000);
  });
  win.on('blur', () => {
    if (!win.isDestroyed()) {
      win.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  win.on('focus', () => {
    if (!win.isDestroyed()) {
      win.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  // info 任务栏隐藏兜底：每次显示后重申 skipTaskbar
  win.on('show', () => {
    if (!win.isDestroyed()) {
      win.setSkipTaskbar(true);
      resetPetMouseGuardIgnore(pet.id);
    }
    notifyTrayPetStateChanged();
  });
  win.on('hide', () => {
    notifyTrayPetStateChanged();
  });
  win.on('closed', () => {
    if (petWindows.get(pet.id) === win) {
      petWindows.delete(pet.id);
    }
    dragSessions.delete(pet.id);
    followDragByPet.delete(pet.id);
    petScreenPos.delete(pet.id);
    petInWindow.delete(pet.id);
    petBoard.delete(pet.id);
    petPanelKind.delete(pet.id);
    prePeekBounds.delete(pet.id);
    flightStates.delete(pet.id);
    setPetMouseGuardDragging(pet.id, false);
    if (primaryPetId === pet.id) {
      lastPrimarySleeping = false;
    }
    notifyTrayPetStateChanged();
    if (petWindows.size === 0) {
      registerPetWindow(null);
    }
  });

  return win;
}

/** 打开全部实例窗口（不存在则按设置创建） */
function openKKDesktopWin(): PetDesktopStatus {
  const configs = resolveDesktopPetConfigs();
  if (configs.length === 0) {
    return buildStatus();
  }
  primaryPetId = configs[0].id;
  // info 补齐缺失实例窗口
  for (const pet of configs) {
    const existing = petWindows.get(pet.id);
    if (!existing || existing.isDestroyed()) {
      createPetWindow(pet);
    }
  }
  // info 关闭已不在配置中的残留窗口（设置删实例后）
  const wanted = new Set(configs.map((pet) => pet.id));
  for (const petId of [...petWindows.keys()]) {
    if (!wanted.has(petId)) {
      closePetWindow(petId);
    }
  }
  const primary = getPrimaryWindow();
  if (primary) {
    registerPetWindow(primary);
  }
  ensurePetIoInitialized();
  for (const win of getAllPetWindows()) {
    if (!win.isVisible()) {
      win.show();
    }
    win.setAlwaysOnTop(true, 'screen-saver');
  }
  return buildStatus();
}

/** 显示全部实例窗口（不存在则创建） */
function showKKDesktopWin(): PetDesktopStatus {
  return openKKDesktopWin();
}

/** 隐藏全部实例窗口 */
function hideKKDesktopWin(): PetDesktopStatus {
  for (const win of getAllPetWindows()) {
    win.hide();
  }
  return buildStatus();
}

/** 下发桌宠托盘动作（睡觉/回到原位；广播到全部实例，各自按自身 petId 执行） */
function sendPetTrayAction(action: 'sleep' | 'home'): void {
  for (const [petId, win] of petWindows) {
    if (!win.isDestroyed()) {
      win.webContents.send(IpcMainKey.PetTrayAction, { action, petId });
    }
  }
}

/** 获取桌宠窗口状态（主实例） */
function getKKDesktopStatus(): PetDesktopStatus {
  return buildStatus();
}

/** 获取主实例窗口实例（未创建/已销毁返回 null） */
function getKKDesktopWin(): BrowserWindow | null {
  return getPrimaryWindow();
}

/** 获取指定实例窗口实例 */
function getPetWindowById(petId: string): BrowserWindow | null {
  const win = petWindows.get(petId);
  return win && !win.isDestroyed() ? win : null;
}

/** 实例 id 列表（外部 API/布局遍历） */
function getPetWindowIds(): string[] {
  return [...petWindows.keys()];
}

/** 按窗口反查 petId（穿透守卫按发送方路由） */
function getPetIdByWindow(win: BrowserWindow): string | null {
  return findPetIdByWindow(win);
}

/** 实例窗口条目快照（petId + 窗口；穿透守卫周期遍历） */
function getPetWindowEntries(): Array<[string, BrowserWindow]> {
  return [...petWindows.entries()].filter(([, win]) => !win.isDestroyed());
}

/** 屏幕几何（显示器工作区并集 + 逐屏列表；窗口跟随物理世界坐标基准） */
function getPetScreenGeometry(): {
  workArea: WorkAreaRect;
  displays: Array<{ id: number; bounds: WindowRect; workArea: WorkAreaRect; scaleFactor: number }>;
} {
  return {
    workArea: buildWorldWorkArea(),
    displays: screen.getAllDisplays().map((d) => ({
      id: d.id,
      bounds: d.bounds,
      workArea: d.workArea,
      scaleFactor: d.scaleFactor,
    })),
  };
}

/** 广播当前碰撞站场（≤16ms 合并；仅多窗时） */
const scheduleFlightBroadcast = (): void => {
  if (petWindows.size < 2 || flightBroadcastTimer !== null) {
    return;
  }
  flightBroadcastTimer = setTimeout(() => {
    flightBroadcastTimer = null;
    const states: Record<
      string,
      { x: number; y: number; vx: number; vy: number; size: number; bottomPad: number }
    > = {};
    for (const [petId, state] of flightStates) {
      states[petId] = state;
    }
    for (const win of getAllPetWindows()) {
      void win.webContents.send(IpcMainKey.PetFlightStates, states);
    }
  }, 16);
  flightBroadcastTimer.unref?.();
};

/** 注册桌宠窗口控制 IPC（幂等：仅注册一次，全部按发送方 petId 路由） */
function registerPetWindowIpc(): void {
  ipcMain.removeHandler(IpcMainKey.PetFinishDrag);
  ipcMain.removeHandler(IpcMainKey.PetWakeWindow);
  ipcMain.removeHandler(IpcMainKey.PetSetWindowSize);
  ipcMain.removeHandler(IpcMainKey.PetSetContentBounds);
  ipcMain.removeHandler(IpcMainKey.PetScreenGeometry);
  ipcMain.removeAllListeners(IpcMainKey.PetDragStart);
  ipcMain.removeAllListeners(IpcMainKey.PetMoveWindow);
  ipcMain.removeAllListeners(IpcMainKey.PetCollideResult);

  // 拖动开始：记录光标与窗口起点，并锁定穿透守卫（防命中区滞后丢失指针捕获）
  ipcMain.on(IpcMainKey.PetDragStart, (event, payloadArg: unknown) => {
    const target = resolveSenderPet(event?.sender);
    if (!target) {
      return;
    }
    const { petId, win } = target;
    const payload = (Array.isArray(payloadArg) ? payloadArg[0] : payloadArg) as
      | { follow?: unknown }
      | undefined;
    /** 是否为跟随式拖动（鲸鱼娘：窗口由跟随通道驱动，主进程不移动窗口） */
    const follow = payload?.follow === true;
    followDragByPet.set(petId, follow);
    // info 以系统光标 DIP 坐标为唯一事实源，避免渲染层 CSS screenX 在混合 DPI 下失真
    const startCursor = screen.getCursorScreenPoint();
    /** 最新实例屏幕坐标（拖动起点以渲染层实际位置为准） */
    const cached = petScreenPos.get(petId);
    if (cached && Number.isFinite(cached.x) && Number.isFinite(cached.y)) {
      petInWindow.set(petId, {
        x: cached.x - win.getBounds().x,
        y: cached.y - win.getBounds().y,
      });
    }
    if (!follow) {
      dragSessions.set(petId, {
        startCursor,
        startWindow: win.getBounds(),
      });
    }
    setPetMouseGuardDragging(petId, true);
  });

  // 拖动位移：按光标累计位移移动该实例窗口（仅精灵球整窗拖动；跟随式拖动忽略）
  ipcMain.on(IpcMainKey.PetMoveWindow, (event) => {
    const target = resolveSenderPet(event?.sender);
    if (!target) {
      return;
    }
    const { petId, win } = target;
    if (followDragByPet.get(petId) === true) {
      return;
    }
    const session = dragSessions.get(petId);
    if (!session) {
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    const rawX = session.startWindow.x + (cursor.x - session.startCursor.x);
    const rawY = session.startWindow.y + (cursor.y - session.startCursor.y);
    const point = clampWindowPoint(
      rawX,
      rawY,
      session.startWindow.width,
      session.startWindow.height,
      workAreaForPoint(cursor),
    );
    const next = { ...session.startWindow, x: point.x, y: point.y };
    win.setBounds(next);
    const inner = petInWindow.get(petId);
    if (inner) {
      petScreenPos.set(petId, { x: next.x + inner.x, y: next.y + inner.y });
    }
  });

  // 拖动落定：返回宠物屏幕坐标供持久化
  ipcMain.handle(IpcMainKey.PetFinishDrag, (event, finalPoint?: { x?: number; y?: number }) => {
    const target = resolveSenderPet(event?.sender);
    if (!target) {
      return { side: null, petX: null, petY: null, petId: null };
    }
    const { petId, win } = target;
    dragSessions.delete(petId);
    followDragByPet.delete(petId);
    setPetMouseGuardDragging(petId, false);
    if (win.isDestroyed()) {
      return { side: null, petX: null, petY: null, petId };
    }
    // info 渲染层回报的宠物左上角屏幕坐标优先（覆盖物理位置/贴边微调后的最终落点）
    if (Number.isFinite(finalPoint?.x) && Number.isFinite(finalPoint?.y)) {
      const bounds = win.getBounds();
      petInWindow.set(petId, {
        x: Math.round(Number(finalPoint?.x) - bounds.x),
        y: Math.round(Number(finalPoint?.y) - bounds.y),
      });
      petScreenPos.set(petId, {
        x: Math.round(Number(finalPoint?.x)),
        y: Math.round(Number(finalPoint?.y)),
      });
    }
    const point = petScreenPos.get(petId) ?? { x: win.getBounds().x, y: win.getBounds().y };
    return { side: null, petX: point.x, petY: point.y, petId };
  });

  // 贴边唤出：窗口回到贴边前位置，返回宠物屏幕坐标
  ipcMain.handle(IpcMainKey.PetWakeWindow, (event) => {
    const target = resolveSenderPet(event?.sender);
    if (!target) {
      return { petX: null, petY: null, petId: null };
    }
    const { petId, win } = target;
    const prev = prePeekBounds.get(petId);
    if (prev) {
      win.setBounds({ ...prev });
      prePeekBounds.delete(petId);
    }
    const point = petScreenPos.get(petId) ?? { x: win.getBounds().x, y: win.getBounds().y };
    return { petX: point.x, petY: point.y, petId };
  });

  // 窗口跟随：渲染层按本体屏幕坐标设置该实例窗口内容区边界（世界坐标 -> 窗口矩形）
  ipcMain.on(IpcMainKey.PetSetContentBounds, (event, payload: unknown) => {
    const target = resolveSenderPet(event?.sender);
    if (!target) {
      return;
    }
    const { petId, win } = target;
    const body = (payload && typeof payload === 'object' ? payload : {}) as {
      x?: unknown;
      y?: unknown;
      width?: unknown;
      height?: unknown;
      boxX?: unknown;
      boxY?: unknown;
      size?: unknown;
      bottomPad?: unknown;
      vx?: unknown;
      vy?: unknown;
    };
    const x = Number(body.x);
    const y = Number(body.y);
    const width = Number(body.width);
    const height = Number(body.height);
    if (![x, y, width, height].every(Number.isFinite)) {
      return;
    }
    const rect = {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
    };
    // info 面板模式/精灵球整窗拖动由其它通道接管窗口边界，此处跳过跟随
    if (petPanelKind.get(petId) !== null || dragSessions.has(petId)) {
      return;
    }
    const current = win.getContentBounds();
    if (
      current.x !== rect.x ||
      current.y !== rect.y ||
      current.width !== rect.width ||
      current.height !== rect.height
    ) {
      win.setContentBounds(rect);
    }
    // info 记录本体窗口内坐标用于铺放推送（渲染层 DOM 位置固定，同步记录即可）
    const boxX = Number(body.boxX);
    const boxY = Number(body.boxY);
    if (Number.isFinite(boxX) && Number.isFinite(boxY)) {
      petScreenPos.set(petId, { x: Math.round(boxX), y: Math.round(boxY) });
      petInWindow.set(petId, { x: Math.round(boxX) - rect.x, y: Math.round(boxY) - rect.y });
    }
    // info 碰撞站场登记：为本实例记录世界坐标包围盒与速度，跨窗广播
    const size = Number(body.size);
    const bottomPad = Number(body.bottomPad);
    const vx = Number(body.vx);
    const vy = Number(body.vy);
    flightStates.set(petId, {
      x: Number.isFinite(boxX) ? boxX : rect.x,
      y: Number.isFinite(boxY) ? boxY : rect.y,
      size: Number.isFinite(size) && size > 0 ? size : flightStates.get(petId)?.size ?? 0,
      bottomPad:
        Number.isFinite(bottomPad) && bottomPad > 0
          ? bottomPad
          : flightStates.get(petId)?.bottomPad ?? 0,
      vx: Number.isFinite(vx) ? vx : 0,
      vy: Number.isFinite(vy) ? vy : 0,
    });
    scheduleFlightBroadcast();
  });

  // 碰撞结果转发：飞行方检测到撞到 targetId -> 把动量结果转发给目标窗口
  ipcMain.on(IpcMainKey.PetCollideResult, (_event, payload: unknown) => {
    const body = (payload && typeof payload === 'object' ? payload : {}) as {
      targetId?: unknown;
      vx?: unknown;
      vy?: unknown;
    };
    const targetId = typeof body.targetId === 'string' ? body.targetId : '';
    const vx = Number(body.vx);
    const vy = Number(body.vy);
    if (!targetId || !Number.isFinite(vx) || !Number.isFinite(vy)) {
      return;
    }
    const targetWin = petWindows.get(targetId);
    if (targetWin && !targetWin.isDestroyed()) {
      void targetWin.webContents.send(IpcMainKey.PetHit, { vx, vy });
    }
  });

  // 屏幕几何查询（渲染层物理世界坐标基准）
  ipcMain.handle(IpcMainKey.PetScreenGeometry, () => getPetScreenGeometry());

  // 碎碎念跨窗触发：主实例调度器请求目标实例窗口执行一次（转发到目标窗口，不回灌发送方）
  ipcMain.removeAllListeners(IpcMainKey.PetWhisperTrigger);
  ipcMain.on(IpcMainKey.PetWhisperTrigger, (_event, payloadArg: unknown) => {
    const body = (Array.isArray(payloadArg) ? payloadArg[0] : payloadArg) as
      | { petId?: unknown }
      | undefined;
    const targetPetId = typeof body?.petId === 'string' ? body.petId : '';
    if (!targetPetId) {
      return;
    }
    const targetWin = petWindows.get(targetPetId);
    if (targetWin && !targetWin.isDestroyed()) {
      void targetWin.webContents.send(IpcMainKey.PetWhisperTrigger, { petId: targetPetId });
    }
  });

  // 桌宠设置补拉（渲染层订阅就绪后请求；消除 ready-to-show 竞态丢推）
  ipcMain.removeAllListeners(IpcMainKey.PetSettingsSync);
  ipcMain.on(IpcMainKey.PetSettingsSync, () => {
    pushPetSettingsSnapshot();
  });

  // 桌宠工作态补拉（渲染层工作事件订阅就绪后请求；消除启动晚于 IDE 任务时漏收 work-start）
  ipcMain.removeAllListeners(IpcMainKey.PetWorkStateSync);
  ipcMain.on(IpcMainKey.PetWorkStateSync, () => {
    pushCurrentWorkState();
  });

  // 实例状态快照上报（各窗 500ms 周期推送本实例；主进程按 petId 聚合缓存）
  ipcMain.removeAllListeners(IpcMainKey.PetStateReport);
  ipcMain.on(IpcMainKey.PetStateReport, (event, payloadArg: unknown) => {
    const target = resolveSenderPet(event?.sender);
    const payload = (Array.isArray(payloadArg) ? payloadArg[0] : payloadArg) as
      | { instances?: PetInstanceSnapshot[] }
      | undefined;
    const reported = Array.isArray(payload?.instances) ? payload.instances : [];
    if (target) {
      const petId = target.petId;
      for (const item of reported) {
        if (!item || typeof item.id !== 'string') {
          continue;
        }
        petScreenPos.set(item.id, { x: item.x, y: item.y });
      }
      // info 主实例睡眠态 → 托盘文案刷新
      if (petId === primaryPetId) {
        const mainSnapshot = reported[0];
        const sleeping = mainSnapshot?.sleeping === true;
        if (sleeping !== lastPrimarySleeping) {
          lastPrimarySleeping = sleeping;
          notifyTrayPetStateChanged();
        }
      }
    }
    // info 聚合全部实例快照（按 id 覆盖），供对外 state 长轮询读取
    const merged = new Map<string, PetInstanceSnapshot>();
    for (const item of getPetDesktopStateSnapshot().instances) {
      merged.set(item.id, item);
    }
    for (const item of reported) {
      if (item && typeof item.id === 'string') {
        merged.set(item.id, item);
      }
    }
    pushPetDesktopInstances([...merged.values()]);
  });

  // 对外 API 事件下发与回执：主进程说/对话/清理请求经事件桥按 petId 定向推给渲染层执行
  ipcMain.removeAllListeners(PET_API_REPLY_CHANNEL);
  ipcMain.on(PET_API_REPLY_CHANNEL, (_event, payloadArg: unknown) => {
    const payload = Array.isArray(payloadArg) ? payloadArg[0] : payloadArg;
    if (!payload || typeof payload !== 'object') {
      return;
    }
    const reply = payload as { requestId?: unknown; ok?: unknown };
    if (typeof reply.requestId !== 'string' || !reply.requestId) {
      return;
    }
    handlePetApiReply(payload as { requestId: string; ok: boolean });
  });
  setPetApiEventSender((petId, payload) => {
    const win = getPetWindowById(petId) ?? getPrimaryWindow();
    if (!win || win.isDestroyed()) {
      return;
    }
    // info 动作类事件走独立通道，渲染层按动作执行（动画/位置/抛掷/睡眠/余额）
    void win.webContents.send(resolvePetApiChannel(payload.type), payload);
  });
  // 任意通道单向推送（第三方菜单整表等）：广播到全部窗口，各窗各自渲染
  setPetApiChannelSender((channel, payload) => {
    const windows = getAllPetWindows();
    if (windows.length === 0) {
      return false;
    }
    for (const win of windows) {
      void win.webContents.send(channel, payload);
    }
    return true;
  });

  // 第三方菜单项点击上报（渲染层 → 主进程入队，注册方长轮询消费）
  ipcMain.removeAllListeners('pet:menu-click');
  ipcMain.on('pet:menu-click', (_event, payloadArg: unknown) => {
    const payload = Array.isArray(payloadArg) ? payloadArg[0] : payloadArg;
    if (!payload || typeof payload !== 'object') {
      return;
    }
    const click = payload as { owner?: unknown; label?: unknown; petId?: unknown };
    if (typeof click.owner !== 'string' || typeof click.label !== 'string') {
      return;
    }
    pushPetApiMenuClick({
      owner: click.owner,
      label: click.label,
      petId: typeof click.petId === 'string' ? click.petId : 'main',
    });
  });

  // 窗口尺寸同步：宠物尺寸变化 / 看板或任务面板切换（逐实例）
  ipcMain.handle(
    IpcMainKey.PetSetWindowSize,
    (event, payload: { size?: number; board?: boolean; tasks?: boolean; chat?: boolean }): boolean => {
      const target = resolveSenderPet(event?.sender);
      if (!target) {
        return false;
      }
      const { petId, win } = target;
      if (win.isDestroyed()) {
        return false;
      }
      /** 当前形态宠物边长（精灵球固定规格，鲸鱼娘取设置尺寸） */
      const isOrb = getPetSettingsStore().getSettings().skin === 'orb';
      const petEdge = isOrb ? ORB_PET_SIZE : getPetSettingsStore().getSettings().size;
      /** 当前本体屏幕坐标（世界坐标） */
      const screenPos = petScreenPos.get(petId) ?? { x: win.getBounds().x, y: win.getBounds().y };
      /** 工作区按宠物所在显示器选择，避免面板/尺寸变化固定回主屏 */
      const workArea = workAreaForPoint(screenPos);
      /** 目标面板种类（对话/任务/看板互斥；同时只会有一种为真） */
      const panelKind: 'board' | 'tasks' | 'chat' | null = payload?.chat
        ? 'chat'
        : payload?.tasks
          ? 'tasks'
          : payload?.board
            ? 'board'
            : null;
      if (panelKind) {
        const panelSize =
          panelKind === 'chat'
            ? PET_CHAT_PANEL
            : panelKind === 'tasks'
              ? PET_TASKS_PANEL
              : PET_BOARD_PANEL;
        const petModeSize = petWindowSize(petEdge);
        const currentBounds = win.getBounds();
        // info 同面板模式已生效时跳过重复规划，仅重推当前布局
        if (
          petPanelKind.get(petId) === panelKind &&
          currentBounds.width >= Math.max(petModeSize.width, panelSize.width) &&
          currentBounds.height >= Math.max(petModeSize.height, panelSize.height)
        ) {
          pushBoardLayout(petId, petBoard.get(petId) ?? { x: 40, y: 48 });
          return true;
        }
        // info 从当前本体屏幕坐标规划面板并集（世界坐标）
        const petRect = {
          x: screenPos.x,
          y: screenPos.y,
          width: petEdge,
          height: petEdge,
        };
        const plan =
          panelKind === 'chat'
            ? planChatLayout(petRect, workArea)
            : panelKind === 'tasks'
              ? planTasksLayout(petRect, workArea)
              : planBoardLayout(petRect, workArea);
        applyBoardPlan(petId, plan, panelKind);
        return true;
      }
      // info 面板模式下的宠物尺寸/形态变化：保持面板打开并按新尺寸重新规划
      if (payload?.size !== undefined && petPanelKind.get(petId)) {
        const kind = petPanelKind.get(petId) ?? 'board';
        const petRect = {
          x: screenPos.x,
          y: screenPos.y,
          width: petEdge,
          height: petEdge,
        };
        const plan =
          kind === 'chat'
            ? planChatLayout(petRect, workArea)
            : kind === 'tasks'
              ? planTasksLayout(petRect, workArea)
              : planBoardLayout(petRect, workArea);
        applyBoardPlan(petId, plan, kind);
        return true;
      }
      // info 从面板模式收回到宠物模式：按本体屏幕坐标重建实体小窗（宠物原地不动）
      const next = buildPetWindowBounds(screenPos.x, screenPos.y, petEdge, workArea);
      win.setBounds(next);
      petInWindow.set(petId, {
        x: Math.round((next.width - petEdge) / 2),
        y: next.height - petEdge,
      });
      petBoard.set(petId, null);
      petPanelKind.set(petId, null);
      pushBoardLayout(petId, null);
      return true;
    },
  );
}

/** 全局 IPC/桥接/守卫初始化（幂等；首个窗口创建时调用） */
function ensurePetIoInitialized(): void {
  if (ioInitialized) {
    return;
  }
  ioInitialized = true;
  initPetIdeEventBridge();
  registerPetWindowIpc();
  initPetMouseGuard();
  // info 主题桥按全部窗口广播（主窗口主题变化时同步全部实例）
  setPetThemeWindowGetter(getPrimaryWindow);
  setPetThemeWindowsProvider(() => getAllPetWindows());
  // info 事件桥按全部窗口广播（工作/用量/通知/设置等全局事件）
  setPetWindowsProvider(() => getAllPetWindows());
}

/** 按当前设置重建/补齐实例窗口（设置增删实例/展示面变更后调用） */
function reconcilePetWindows(): void {
  const configs = resolveDesktopPetConfigs();
  if (configs.length === 0) {
    return;
  }
  primaryPetId = configs[0].id;
  const wanted = new Set(configs.map((pet) => pet.id));
  // info 关闭已移除实例
  for (const petId of [...petWindows.keys()]) {
    if (!wanted.has(petId)) {
      closePetWindow(petId);
    }
  }
  // info 补齐新增实例
  for (const pet of configs) {
    const existing = petWindows.get(pet.id);
    if (!existing || existing.isDestroyed()) {
      createPetWindow(pet);
    }
  }
  const primary = getPrimaryWindow();
  if (primary) {
    registerPetWindow(primary);
  }
}

export {
  closeKKDesktopWin,
  getKKDesktopStatus,
  getKKDesktopWin,
  hideKKDesktopWin,
  openKKDesktopWin,
  sendPetTrayAction,
  showKKDesktopWin,
  // info 多窗口扩展
  getAllPetWindows,
  getPetWindowById,
  getPetWindowIds,
  getPetIdByWindow,
  getPetWindowEntries,
  getPetScreenGeometry,
  reconcilePetWindows,
};
