import { BrowserWindow, ipcMain, screen } from 'electron';
import { IpcMainKey } from '../../../consts';
import { PreloadPath, KKDesktopPath } from '../../../main';
import {
  initPetIdeEventBridge,
  pushCurrentWorkState,
  registerPetWindow,
  pushPetSettingsSnapshot,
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
import { setPetThemeWindowGetter } from '../../petDesktop/petThemeBridge';

/** 桌宠窗口实例 */
let kkDesktopWin: BrowserWindow | null = null;

/** 贴边前窗口边界记忆（贴边唤出恢复） */
let prePeekBounds: WindowRect | null = null;

/** 拖动会话（记录起点光标与窗口边界；null=不在拖动会话） */
let dragSession: {
  /** 起点光标屏幕坐标 */
  startCursor: { x: number; y: number };
  /** 起点窗口边界（拖动按光标位移移动该窗口） */
  startWindow: WindowRect;
} | null = null;

/** 当前宠物窗口内坐标（宠物模式下渲染层铺放宠物用；看板切换后刷新） */
let currentPetInWindow = { x: 0, y: 0 };

/** 当前看板窗口内坐标（null=宠物模式；跳过重规划时重推用） */
let currentPetBoard: { x: number; y: number } | null = null;

/** 当前面板种类（board=用量看板 / tasks=任务列表 / chat=对话面板；null=宠物模式） */
let currentPetPanelKind: 'board' | 'tasks' | 'chat' | null = null;

/** 主实例上次睡眠态（托盘「睡觉/起来」文案刷新判定） */
let lastPetSleeping = false;

/** 托盘刷新防抖定时器 */
let trayRefreshTimer: ReturnType<typeof setTimeout> | null = null;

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

/** 取屏幕坐标点所在显示器的工作区 */
const workAreaForPoint = (point: { x: number; y: number }): WorkAreaRect =>
  screen.getDisplayNearestPoint(point).workArea;

/** 构建窗口状态快照 */
function buildStatus(): PetDesktopStatus {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return { exists: false, visible: false, bounds: null };
  }
  return {
    exists: true,
    visible: kkDesktopWin.isVisible(),
    bounds: kkDesktopWin.getBounds(),
  };
}

/** 关闭桌宠窗口 */
function closeKKDesktopWin(): void {
  if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
    kkDesktopWin.close();
  }
  kkDesktopWin = null;
}

/** 初始布局构建结果 */
type PetInitialLayout = {
  /** 宠物小窗边界（仅包含宠物与顶部气泡预留区） */
  window: WindowRect;
  /** 宠物左上角窗口内坐标（底部水平居中） */
  pet: { x: number; y: number };
};

/** 计算初始布局：按首只实例尺寸/位置构建实体小窗，宠物贴窗口底部居中 */
function buildInitialLayout(): PetInitialLayout {
  const { pets, size, skin } = getPetSettingsStore().getSettings();
  /** 首只实例配置（多实例渲染归后续任务，此处仅消费第一只的位置与尺寸） */
  const pet = pets[0];
  /** 当前形态宠物边长（精灵球固定规格，鲸鱼娘取实例尺寸） */
  const petSize = skin === 'orb' ? ORB_PET_SIZE : pet ? pet.size : size;
  /** 用户拖拽保存的绝对屏幕坐标（优先；缺失时回退贴角配置） */
  const savedX = pet?.position.screenX;
  const savedY = pet?.position.screenY;
  if (Number.isFinite(savedX) && Number.isFinite(savedY)) {
    /** 已保存位置所在显示器工作区（副屏缺失时由最近显示器兜底） */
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
  };
}

/** 当前宠物屏幕坐标（按窗口边界 + 记录的宠物窗口内坐标换算） */
function currentPetScreenPoint(bounds: WindowRect): { x: number; y: number } {
  return { x: bounds.x + currentPetInWindow.x, y: bounds.y + currentPetInWindow.y };
}

/** 注册桌宠窗口控制 IPC（幂等：重复注册前先清理） */
function registerPetWindowIpc(): void {
  ipcMain.removeHandler(IpcMainKey.PetFinishDrag);
  ipcMain.removeHandler(IpcMainKey.PetWakeWindow);
  ipcMain.removeHandler(IpcMainKey.PetSetWindowSize);
  ipcMain.removeAllListeners(IpcMainKey.PetDragStart);
  ipcMain.removeAllListeners(IpcMainKey.PetMoveWindow);

  // 拖动开始：记录光标与窗口起点，并锁定穿透守卫（防命中区滞后丢失指针捕获）
  ipcMain.on(IpcMainKey.PetDragStart, () => {
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return;
    }
    // info 以系统光标 DIP 坐标为唯一事实源，避免渲染层 CSS screenX 在混合 DPI 下失真
    const startCursor = screen.getCursorScreenPoint();
    /** 最新实例状态快照（拖动起点以渲染层实际位置为准） */
    const cachedMain =
      getPetDesktopStateSnapshot().instances.find((item) => item.id === 'main') ??
      getPetDesktopStateSnapshot().instances[0];
    if (cachedMain && Number.isFinite(cachedMain.x) && Number.isFinite(cachedMain.y)) {
      currentPetInWindow = { x: cachedMain.x, y: cachedMain.y };
    }
    dragSession = {
      startCursor,
      startWindow: kkDesktopWin.getBounds(),
    };
    setPetMouseGuardDragging(true);
  });

  // 拖动位移：按光标累计位移移动实体小窗，跨屏时夹取到目标显示器工作区
  ipcMain.on(IpcMainKey.PetMoveWindow, () => {
    if (!kkDesktopWin || kkDesktopWin.isDestroyed() || !dragSession) {
      return;
    }
    // info 以系统光标 DIP 坐标为唯一事实源，避免渲染层 CSS screenX 在混合 DPI 下失真
    const cursor = screen.getCursorScreenPoint();
    /** 目标窗口左上角（保持窗口尺寸与抓取偏移） */
    const rawX = dragSession.startWindow.x + (cursor.x - dragSession.startCursor.x);
    const rawY = dragSession.startWindow.y + (cursor.y - dragSession.startCursor.y);
    const point = clampWindowPoint(
      rawX,
      rawY,
      dragSession.startWindow.width,
      dragSession.startWindow.height,
      workAreaForPoint(cursor),
    );
    kkDesktopWin.setBounds({ ...dragSession.startWindow, x: point.x, y: point.y });
  });

  // 拖动落定：返回宠物屏幕坐标供持久化
  ipcMain.handle(IpcMainKey.PetFinishDrag, (_event, finalPoint?: { x?: number; y?: number }) => {
    dragSession = null;
    setPetMouseGuardDragging(false);
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return { side: null, petX: null, petY: null };
    }
    // info 渲染层回报的宠物左上角屏幕坐标优先（覆盖物理位置/贴边微调后的最终落点）
    if (Number.isFinite(finalPoint?.x) && Number.isFinite(finalPoint?.y)) {
      const bounds = kkDesktopWin.getBounds();
      currentPetInWindow = {
        x: Math.round(Number(finalPoint?.x) - bounds.x),
        y: Math.round(Number(finalPoint?.y) - bounds.y),
      };
    }
    const bounds = kkDesktopWin.getBounds();
    const petPoint = currentPetScreenPoint(bounds);
    return { side: null, petX: petPoint.x, petY: petPoint.y };
  });

  // 贴边唤出：窗口回到贴边前位置，返回宠物屏幕坐标
  ipcMain.handle(IpcMainKey.PetWakeWindow, () => {
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return { petX: null, petY: null };
    }
    if (prePeekBounds) {
      kkDesktopWin.setBounds({ ...prePeekBounds });
      prePeekBounds = null;
    }
    const bounds = kkDesktopWin.getBounds();
    const petPoint = currentPetScreenPoint(bounds);
    return { petX: petPoint.x, petY: petPoint.y };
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

  // 实例状态快照上报（渲染层 500ms 周期推送；缓存供对外 state 长轮询消费）
  ipcMain.removeAllListeners(IpcMainKey.PetStateReport);
  ipcMain.on(
    IpcMainKey.PetStateReport,
    (
      _event,
      payloadArg:
        | { instances?: PetInstanceSnapshot[] }
        | Array<{ instances?: PetInstanceSnapshot[] }>,
    ) => {
      // info preload reportState 传单对象；通用 sendMessage 传数组参数，取首元素兜底
      const payload = Array.isArray(payloadArg) ? payloadArg[0] : payloadArg;
      const instances = Array.isArray(payload?.instances) ? payload.instances : [];
      pushPetDesktopInstances(instances);
      /** 主实例状态快照（坐标与睡眠态共用） */
      const mainSnapshot = instances.find((item) => item.id === 'main') ?? instances[0];
      /** 当前是否睡眠中 */
      const sleeping = mainSnapshot?.sleeping === true;
      if (sleeping !== lastPetSleeping) {
        lastPetSleeping = sleeping;
        notifyTrayPetStateChanged();
      }
      // info 面板规划/拖动落定以宠物实时坐标为准；拖动中由拖动会话接管，避免旧上报回跳
      if (!dragSession) {
        if (
          mainSnapshot &&
          Number.isFinite(mainSnapshot.x) &&
          Number.isFinite(mainSnapshot.y)
        ) {
          currentPetInWindow = { x: mainSnapshot.x, y: mainSnapshot.y };
        }
      }
    },
  );

  // 对外 API 事件下发与回执：主进程说/对话/清理请求经事件桥推给渲染层执行
  ipcMain.removeAllListeners(PET_API_REPLY_CHANNEL);
  ipcMain.on(PET_API_REPLY_CHANNEL, (_event, payloadArg: unknown) => {
    // info preload 传数组参数，取首元素兜底
    const payload = Array.isArray(payloadArg) ? payloadArg[0] : payloadArg;
    if (!payload || typeof payload !== 'object') {
      return;
    }
    /** 回执负载（requestId 必填，缺失即丢弃） */
    const reply = payload as { requestId?: unknown; ok?: unknown };
    if (typeof reply.requestId !== 'string' || !reply.requestId) {
      return;
    }
    handlePetApiReply(payload as { requestId: string; ok: boolean });
  });
  setPetApiEventSender((_petId, payload) => {
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return;
    }
    // info 动作类事件走独立通道，渲染层按动作执行（动画/位置/抛掷/睡眠/余额）
    void kkDesktopWin.webContents.send(resolvePetApiChannel(payload.type), payload);
  });
  // 任意通道单向推送（第三方菜单整表等）
  setPetApiChannelSender((channel, payload) => {
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return false;
    }
    void kkDesktopWin.webContents.send(channel, payload);
    return true;
  });

  // 第三方菜单项点击上报（渲染层 → 主进程入队，注册方长轮询消费）
  ipcMain.removeAllListeners('pet:menu-click');
  ipcMain.on('pet:menu-click', (_event, payloadArg: unknown) => {
    /** 点击负载（preload 传数组，取首元素兜底） */
    const payload = Array.isArray(payloadArg) ? payloadArg[0] : payloadArg;
    if (!payload || typeof payload !== 'object') {
      return;
    }
    /** 收窄后的点击事件 */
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

  // 窗口尺寸同步：宠物尺寸变化 / 看板或任务面板切换（同状态重复请求直接跳过，防渲染层 effect 抖动引发振荡）
  ipcMain.handle(
    IpcMainKey.PetSetWindowSize,
    (_event, payload: { size?: number; board?: boolean; tasks?: boolean; chat?: boolean }): boolean => {
      if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
        return false;
      }
      /** 当前形态宠物边长（精灵球固定规格，鲸鱼娘取设置尺寸） */
      const isOrb = getPetSettingsStore().getSettings().skin === 'orb';
      const petEdge = isOrb ? ORB_PET_SIZE : getPetSettingsStore().getSettings().size;
      /** 当前窗口边界；工作区按宠物所在显示器选择，避免面板/尺寸变化固定回主屏 */
      const currentBounds = kkDesktopWin.getBounds();
      const workArea = workAreaForPoint(currentPetScreenPoint(currentBounds));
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
        // info 同面板模式已生效时跳过重复规划，仅重推当前布局（渲染层可能刚挂载或状态已复位）
        if (
          currentPetPanelKind === panelKind &&
          currentBounds.width >= Math.max(petModeSize.width, panelSize.width) &&
          currentBounds.height >= Math.max(petModeSize.height, panelSize.height)
        ) {
          pushBoardLayout(currentPetBoard ?? { x: 40, y: 48 });
          return true;
        }
        // info 从当前窗口反解宠物屏幕坐标（currentPetInWindow 在宠物/面板模式下均记录宠物位置）；
        // info 面板间直接切换时不得用宠物模式换算，否则会把当前面板窗口当成宠物窗口导致错位
        const petRect = {
          x: currentBounds.x + currentPetInWindow.x,
          y: currentBounds.y + currentPetInWindow.y,
          width: petEdge,
          height: petEdge,
        };
        const plan =
          panelKind === 'chat'
            ? planChatLayout(petRect, workArea)
            : panelKind === 'tasks'
              ? planTasksLayout(petRect, workArea)
              : planBoardLayout(petRect, workArea);
        applyBoardPlan(plan, panelKind);
        return true;
      }
      // info 面板模式下的宠物尺寸/形态变化：保持面板打开并按新尺寸重新规划（避免窗口收回导致面板被裁）
      if (payload?.size !== undefined && currentPetPanelKind) {
        const kind = currentPetPanelKind;
        const petRect = {
          x: currentBounds.x + currentPetInWindow.x,
          y: currentBounds.y + currentPetInWindow.y,
          width: petEdge,
          height: petEdge,
        };
        const plan =
          kind === 'chat'
            ? planChatLayout(petRect, workArea)
            : kind === 'tasks'
              ? planTasksLayout(petRect, workArea)
              : planBoardLayout(petRect, workArea);
        applyBoardPlan(plan, kind);
        return true;
      }
      // info 宠物模式已生效（窗口高等于宠物模式高度）时跳过重复重设，仅重推宠物铺放
      const petModeSize = petWindowSize(petEdge);
      if (currentBounds.height === petModeSize.height && currentPetPanelKind === null) {
        pushBoardLayout(null);
        return true;
      }
      // info 从面板模式收回到宠物模式：按宠物屏幕坐标重建实体小窗（宠物原地不动）
      const petScreenX = currentBounds.x + currentPetInWindow.x;
      const petScreenY = currentBounds.y + currentPetInWindow.y;
      const next = buildPetWindowBounds(petScreenX, petScreenY, petEdge, workArea);
      kkDesktopWin.setBounds(next);
      currentPetInWindow = {
        x: Math.round((next.width - petEdge) / 2),
        y: next.height - petEdge,
      };
      currentPetBoard = null;
      currentPetPanelKind = null;
      pushBoardLayout(null);
      return true;
    },
  );
}

/** 应用面板布局：窗口切到并集边界并记录宠物/面板窗口内坐标，推送渲染层铺放 */
function applyBoardPlan(plan: BoardLayoutPlan, kind: 'board' | 'tasks' | 'chat'): void {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return;
  }
  kkDesktopWin.setBounds(plan.window);
  currentPetInWindow = plan.pet;
  currentPetBoard = plan.board;
  currentPetPanelKind = kind;
  // info 进入面板模式时清理贴边记忆（面板窗口不是宠物窗口，不应被贴边唤出覆盖）
  prePeekBounds = null;
  pushBoardLayout(plan.board);
}

/** 推送看板布局（null=回到宠物模式，渲染层恢复铺放）；随 ready-to-show 与模式切换触发 */
function pushBoardLayout(board: { x: number; y: number } | null): void {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return;
  }
  void kkDesktopWin.webContents.send(IpcMainKey.PetBoardLayout, {
    board,
    pet: currentPetInWindow,
  });
}

/** 创建桌宠窗口（实体小窗：仅包裹宠物与顶部气泡预留区，空白区点击落到桌面） */
function createKKDesktopWin(): BrowserWindow {
  // info 按首只实例尺寸/位置构建宠物小窗，宠物贴窗口底部居中
  const initial = buildInitialLayout();
  prePeekBounds = null;
  dragSession = null;
  currentPetInWindow = initial.pet;
  currentPetBoard = null;
  currentPetPanelKind = null;
  kkDesktopWin = new BrowserWindow({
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

  // info 主题桥按窗口读取器下发：窗口销毁后读取器返回 null
  setPetThemeWindowGetter(() =>
    kkDesktopWin && !kkDesktopWin.isDestroyed() ? kkDesktopWin : null,
  );
  kkDesktopWin.loadURL(KKDesktopPath);
  // info 注册窗口引用、启动 ide 内核事件桥、窗口控制 IPC 与穿透守卫（幂等）
  registerPetWindow(kkDesktopWin);
  initPetIdeEventBridge();
  registerPetWindowIpc();
  // info 初始全穿透（守卫按渲染层上报的交互矩形动态切换；窗口空白区点击落到桌面）
  kkDesktopWin.setIgnoreMouseEvents(true);
  initPetMouseGuard();
  kkDesktopWin.once('ready-to-show', () => {
    kkDesktopWin?.setOpacity(1);
    kkDesktopWin?.show();
    kkDesktopWin?.setAlwaysOnTop(true, 'screen-saver');
    // info Windows 下窗口显示后可能重新登记任务栏按钮，显示后再次强制隐藏（与壁纸窗口一致）
    kkDesktopWin?.setSkipTaskbar(true);
    // info 显示后重申初始穿透，避免 Windows show 重置 ignore 状态后小窗空白区拦截点击
    resetPetMouseGuardIgnore();
    // info 首帧推送设置快照与宠物铺放坐标（渲染层按坐标摆放宠物）
    pushPetSettingsSnapshot();
    pushBoardLayout(null);
    // info 延迟补发当前工作态：ready-to-show 时渲染层事件订阅可能尚未建立，
    // 立即推送会丢首事件；延迟 1s 等订阅挂载后再补发。回调内窗口可能已销毁，
    // pushCurrentWorkState 内部对空窗口静默，天然安全且幂等。
    setTimeout(() => {
      pushCurrentWorkState();
    }, 1000);
  });
  kkDesktopWin.on('blur', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  kkDesktopWin.on('focus', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  // info 任务栏隐藏兜底：每次显示后重申 skipTaskbar，避免 hide→show 后重新出现任务栏条目
  kkDesktopWin.on('show', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setSkipTaskbar(true);
      resetPetMouseGuardIgnore();
    }
    notifyTrayPetStateChanged();
  });
  kkDesktopWin.on('hide', () => {
    notifyTrayPetStateChanged();
  });
  kkDesktopWin.on('closed', () => {
    setPetThemeWindowGetter(null);
    lastPetSleeping = false;
    notifyTrayPetStateChanged();
    registerPetWindow(null);
    // info 窗口销毁后事件桥不再有接收方，摘除发送器避免请求空等超时
    setPetApiEventSender(null);
    setPetApiChannelSender(null);
    kkDesktopWin = null;
    prePeekBounds = null;
    dragSession = null;
    setPetMouseGuardDragging(false);
    currentPetBoard = null;
    currentPetPanelKind = null;
  });

  return kkDesktopWin;
}

/** 打开桌宠窗口（不存在则创建） */
function openKKDesktopWin(): PetDesktopStatus {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    createKKDesktopWin();
  } else {
    kkDesktopWin.show();
    kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
  }
  return buildStatus();
}

/** 显示桌宠窗口（不存在则创建） */
function showKKDesktopWin(): PetDesktopStatus {
  return openKKDesktopWin();
}

/** 隐藏桌宠窗口 */
function hideKKDesktopWin(): PetDesktopStatus {
  kkDesktopWin?.hide();
  return buildStatus();
}

/** 下发桌宠托盘动作（睡觉/回到原位；无窗口时静默） */
function sendPetTrayAction(action: 'sleep' | 'home'): void {
  const win = getKKDesktopWin();
  if (!win) {
    return;
  }
  win.webContents.send(IpcMainKey.PetTrayAction, { action, petId: 'main' });
}

/** 获取桌宠窗口状态 */
function getKKDesktopStatus(): PetDesktopStatus {
  return buildStatus();
}

/** 获取桌宠窗口实例（未创建/已销毁返回 null） */
function getKKDesktopWin(): BrowserWindow | null {
  if (kkDesktopWin?.isDestroyed()) {
    kkDesktopWin = null;
  }
  return kkDesktopWin;
}

export {
  closeKKDesktopWin,
  getKKDesktopStatus,
  getKKDesktopWin,
  hideKKDesktopWin,
  openKKDesktopWin,
  sendPetTrayAction,
  showKKDesktopWin,
};
