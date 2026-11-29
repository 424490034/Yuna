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
import { initPetMouseGuard } from '../../petDesktop/petMouseGuard';
import {
  clampWindowPoint,
  ORB_PET_SIZE,
  petWindowSize,
  planBoardLayout,
  planTasksLayout,
  PET_BOARD_PANEL,
  PET_TASKS_PANEL,
} from './petWindowGeometry';
import type { BoardLayoutPlan, WindowRect, WorkAreaRect } from './petWindowGeometry';
import type { PetDesktopStatus } from './types';
import {
  pushPetDesktopInstances,
  getPetDesktopStateSnapshot,
  type PetInstanceSnapshot,
} from '../../petDesktop/petDesktopStateCache';
import {
  createPetTray,
  destroyPetTray,
  refreshPetTrayMenu,
} from '../../tray/petTray';
import {
  handlePetApiReply,
  PET_API_REPLY_CHANNEL,
  resolvePetApiChannel,
  setPetApiChannelSender,
  setPetApiEventSender,
} from '../../petDesktop/petApiEventBridge';
import { pushPetApiMenuClick } from '../../petDesktop/petApiMenu';

/** 桌宠窗口实例 */
let kkDesktopWin: BrowserWindow | null = null;

/** 贴边前窗口边界记忆（贴边唤出恢复） */
let prePeekBounds: WindowRect | null = null;

/** 拖动会话基点（拖动期间首个 move 记录；null=不在拖动会话） */
let dragBaseBounds: WindowRect | null = null;

/** 当前宠物窗口内坐标（宠物模式下渲染层铺放宠物用；看板切换后刷新） */
let currentPetInWindow = { x: 0, y: 0 };

/** 当前看板窗口内坐标（null=宠物模式；跳过重规划时重推用） */
let currentPetBoard: { x: number; y: number } | null = null;

/** 当前面板种类（board=用量看板 / tasks=任务列表；null=宠物模式） */
let currentPetPanelKind: 'board' | 'tasks' | null = null;

/** 取屏幕坐标点所在显示器的工作区 */
const workAreaForPoint = (point: { x: number; y: number }): WorkAreaRect =>
  screen.getDisplayNearestPoint(point).workArea;

/** 取光标所在显示器的工作区 */
const cursorWorkArea = (): WorkAreaRect => workAreaForPoint(screen.getCursorScreenPoint());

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

/** 主实例是否睡觉中（读渲染层上报的状态缓存；无上报时视为未睡） */
function isPetSleeping(): boolean {
  const { instances } = getPetDesktopStateSnapshot();
  const main = instances.find((item) => item.id === 'main') ?? instances[0];
  return main?.sleeping === true;
}

/** 注册桌宠独立托盘（窗口创建时调用；宿主端口收敛窗口控制与动作下发入口） */
function registerPetTray(): void {
  createPetTray({
    getVisible: () => buildStatus().visible,
    getSleeping: isPetSleeping,
    getPetId: () => 'main',
    show: () => {
      showKKDesktopWin();
    },
    hide: () => {
      hideKKDesktopWin();
    },
    close: () => {
      closeKKDesktopWin();
    },
    // 负载与渲染层 pet-menu:action 同形，由渲染层转既有动作总线消费
    sendAction: (payload) => {
      if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
        return;
      }
      void kkDesktopWin.webContents.send(IpcMainKey.PetTrayAction, payload);
    },
  });
}

/** 初始布局构建结果 */
type PetInitialLayout = {
  /** 窗口边界（覆盖宠物所在显示器工作区） */
  window: WindowRect;
  /** 宠物左上角窗口内坐标 */
  pet: { x: number; y: number };
};

/** 计算初始布局：窗口覆盖宠物所在显示器工作区，宠物按首只实例贴角配置换算窗口内坐标 */
function buildInitialLayout(): PetInitialLayout {
  // info posX/posY 为遗留字段（T1 契约保留不读取），初始位置以 pets[0] 贴角配置为准
  const { pets, size } = getPetSettingsStore().getSettings();
  /** 首只实例配置（多实例渲染归后续任务，此处仅消费第一只的贴角位置与尺寸） */
  const pet = pets[0];
  /** 宠物展示尺寸（实例未配置时回全局 size，二者归一化后均有效） */
  const petSize = pet ? pet.size : size;
  /** 贴角与边距（实例缺失或字段非法时回默认 top-right/24/100） */
  const corner = pet?.position.corner ?? 'top-right';
  const marginX = Number.isFinite(pet?.position.marginX) ? pet.position.marginX : 24;
  const marginY = Number.isFinite(pet?.position.marginY) ? pet.position.marginY : 100;
  // info 桌面窗仅主屏形态（多显示器归属归后续任务），工作区取主屏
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
  return {
    window: { x: workArea.x, y: workArea.y, width: workArea.width, height: workArea.height },
    pet: { x: petX - workArea.x, y: petY - workArea.y },
  };
}

/** 当前宠物屏幕坐标（窗口覆盖工作区后统一按记录的窗口内坐标换算） */
function currentPetScreenPoint(bounds: WindowRect): { x: number; y: number } {
  return { x: bounds.x + currentPetInWindow.x, y: bounds.y + currentPetInWindow.y };
}

/** 注册桌宠窗口控制 IPC（幂等：重复注册前先清理） */
function registerPetWindowIpc(): void {
  ipcMain.removeHandler(IpcMainKey.PetFinishDrag);
  ipcMain.removeHandler(IpcMainKey.PetWakeWindow);
  ipcMain.removeHandler(IpcMainKey.PetSetWindowSize);
  ipcMain.removeAllListeners(IpcMainKey.PetMoveWindow);

  // 拖动位移：以拖动会话起点为基准按累计位移移动窗口（clamp 工作区内）
  ipcMain.on(IpcMainKey.PetMoveWindow, (_event, delta: { dx: number; dy: number }) => {
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return;
    }
    if (!dragBaseBounds) {
      dragBaseBounds = kkDesktopWin.getBounds();
    }
    const base = dragBaseBounds;
    const point = {
      x: base.x + (Number(delta?.dx) || 0),
      y: base.y + (Number(delta?.dy) || 0),
    };
    // info 按光标所在显示器夹取：拖动跨屏时由目标显示器接管，窗口不跨屏拼接
    const clamped = clampWindowPoint(point.x, point.y, base.width, base.height, cursorWorkArea());
    kkDesktopWin.setBounds({ ...clamped, width: base.width, height: base.height });
  });

  // 拖动落定：返回宠物屏幕坐标供持久化（窗口恒覆盖工作区后不再触发贴边吸附）
  ipcMain.handle(IpcMainKey.PetFinishDrag, () => {
    dragBaseBounds = null;
    if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
      return { side: null, petX: null, petY: null };
    }
    const bounds = kkDesktopWin.getBounds();
    // info 窗口策略改造后窗口恒覆盖所在显示器工作区（恒贴边），贴边判定不再适用，
    // info 拖动落定统一返回宠物屏幕坐标持久化；贴边唤出链路保留供后续策略复用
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
      pushPetDesktopInstances(Array.isArray(payload?.instances) ? payload.instances : []);
      // info 睡觉状态随上报变化：刷新托盘「睡觉/起来」文案
      refreshPetTrayMenu();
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
    (_event, payload: { size?: number; board?: boolean; tasks?: boolean }): boolean => {
      if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
        return false;
      }
      /** 当前形态宠物边长（精灵球固定规格，鲸鱼娘取设置尺寸） */
      const isOrb = getPetSettingsStore().getSettings().skin === 'orb';
      const petEdge = isOrb ? ORB_PET_SIZE : getPetSettingsStore().getSettings().size;
      /** 当前窗口边界；工作区按宠物所在显示器选择，避免面板/尺寸变化固定回主屏 */
      const currentBounds = kkDesktopWin.getBounds();
      const workArea = workAreaForPoint(currentPetScreenPoint(currentBounds));
      /** 目标面板种类（task 优先；两者互斥） */
      const panelKind: 'board' | 'tasks' | null = payload?.tasks
        ? 'tasks'
        : payload?.board
          ? 'board'
          : null;
      if (panelKind) {
        const panelSize = panelKind === 'tasks' ? PET_TASKS_PANEL : PET_BOARD_PANEL;
        const petModeSize = petWindowSize(petEdge);
        // info 同面板模式已生效时跳过重复规划，仅重推当前布局（渲染层可能刚挂载或状态已复位）
        if (
          currentPetPanelKind === panelKind &&
          currentBounds.width >= Math.max(petModeSize.width, panelSize.width)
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
          panelKind === 'tasks'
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
          kind === 'tasks' ? planTasksLayout(petRect, workArea) : planBoardLayout(petRect, workArea);
        applyBoardPlan(plan, kind);
        return true;
      }
      // info 宠物模式已生效（窗口高等于宠物模式高度）时跳过重复重设，仅重推宠物铺放
      const petModeSize = petWindowSize(petEdge);
      if (currentBounds.height === petModeSize.height && currentPetPanelKind === null) {
        pushBoardLayout(null);
        return true;
      }
      // info 从面板模式收回到宠物模式：窗口恢复覆盖工作区，宠物按屏幕坐标换算窗口内位置（原地不动）
      const petScreenX = currentBounds.x + currentPetInWindow.x;
      const petScreenY = currentBounds.y + currentPetInWindow.y;
      const next = { x: workArea.x, y: workArea.y, width: workArea.width, height: workArea.height };
      kkDesktopWin.setBounds(next);
      currentPetInWindow = {
        x: Math.min(Math.max(petScreenX - workArea.x, 0), Math.max(0, workArea.width - petEdge)),
        y: Math.min(Math.max(petScreenY - workArea.y, 0), Math.max(0, workArea.height - petEdge)),
      };
      currentPetBoard = null;
      currentPetPanelKind = null;
      pushBoardLayout(null);
      return true;
    },
  );
}

/** 应用面板布局：窗口切到并集边界并记录宠物/面板窗口内坐标，推送渲染层铺放 */
function applyBoardPlan(plan: BoardLayoutPlan, kind: 'board' | 'tasks'): void {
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

/** 创建桌宠窗口（覆盖工作区透明大窗：宠物在窗口内自由活动，空白区点击落到桌面） */
function createKKDesktopWin(): BrowserWindow {
  // info 窗口覆盖宠物所在显示器工作区，宠物按首只实例贴角配置换算窗口内坐标
  const initial = buildInitialLayout();
  prePeekBounds = null;
  dragBaseBounds = null;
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
    // info 窗口固定覆盖工作区不可调整（内部布局由宠物位置/看板模式驱动）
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

  kkDesktopWin.loadURL(KKDesktopPath);
  // info 注册窗口引用、启动 ide 内核事件桥、窗口控制 IPC 与穿透守卫（幂等）
  registerPetWindow(kkDesktopWin);
  initPetIdeEventBridge();
  registerPetWindowIpc();
  // info 创建桌宠独立托盘（与主托盘分离，便于隐藏/遮挡后唤回）
  registerPetTray();
  // info 初始全穿透（守卫按渲染层上报的交互矩形动态切换；窗口空白区点击落到桌面）
  kkDesktopWin.setIgnoreMouseEvents(true);
  initPetMouseGuard();
  kkDesktopWin.once('ready-to-show', () => {
    kkDesktopWin?.setOpacity(1);
    kkDesktopWin?.show();
    kkDesktopWin?.setAlwaysOnTop(true, 'screen-saver');
    // info Windows 下窗口显示后可能重新登记任务栏按钮，显示后再次强制隐藏（与壁纸窗口一致）
    kkDesktopWin?.setSkipTaskbar(true);
    // info 实体窗口原生响应鼠标，不设置穿透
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
    }
    // info 显示状态变化后同步托盘「显示/隐藏桌宠」文案
    refreshPetTrayMenu();
  });
  kkDesktopWin.on('hide', () => {
    // info 隐藏状态变化后同步托盘「显示/隐藏桌宠」文案
    refreshPetTrayMenu();
  });
  kkDesktopWin.on('closed', () => {
    registerPetWindow(null);
    // info 窗口销毁后事件桥不再有接收方，摘除发送器避免请求空等超时
    setPetApiEventSender(null);
    setPetApiChannelSender(null);
    kkDesktopWin = null;
    prePeekBounds = null;
    dragBaseBounds = null;
    currentPetBoard = null;
    currentPetPanelKind = null;
    // info 窗口销毁时一并回收桌宠托盘；再次打开窗口会在创建流程中重新注册托盘
    destroyPetTray();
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
  showKKDesktopWin,
};
