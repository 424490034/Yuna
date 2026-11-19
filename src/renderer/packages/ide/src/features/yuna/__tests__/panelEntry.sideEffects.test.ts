// 引入路径处理能力
import path from 'node:path';
// 引入 axios 以监听实例创建
import axios from 'axios';
// 引入静态扫描与分类入口
import { scan, scanRun } from '../../../../../../../../scripts/ai-retirement/scanPanelImports';

// 面板门面绝对路径
const PANEL_ENTRY = path.resolve(__dirname, '..', 'panelEntry.ts');

/*
 * 已复核的加载期全局副作用白名单：
 * - localStore 在模块加载时注册 pagehide/visibilitychange 冲刷监听（有 window 守卫）；
 * - monacoSetup 在 Monaco 加载后读取初始主题并切换到 void 主题。
 * 除此之外的 review 类副作用一律视为新增风险。
 */
const REVIEWED_EFFECT_FILES = [
  /utils\/localStore\.ts$/,
  /utils\/monacoSetup\.ts$/,
];

/*
 * 整闭包动态导入阻塞说明（P0-14）：
 * ts-jest 以 CommonJS 编译，require('../panelEntry') 会加载完整面板闭包，其中包含：
 * - monacoEnvironment.ts 的 `?worker` / `?worker&url` 导入；
 * - ChatMarkdown / devEnv / useSettings 等模块的 `import.meta.env`；
 * - react-markdown、@chenglou/pretext 等未进入 transformIgnorePatterns 的 ESM 包。
 * 不修改 jest 配置的前提下无法导入整闭包，故整闭包保留静态断言；
 * backendReady / setupAxios 的窄口径动态断言见下方独立用例。
 */
describe('panelEntry 副作用基线', () => {
  // 静态断言：I/O 类必须为 0
  it('静态扫描 io 类副作用为 0，且 setupAxios/backendReady 不再产生真实副作用', () => {
    // 面板门面扫描与分类结果
    const run = scanRun(PANEL_ENTRY);
    // io 类必须为空
    expect(run.summary.io).toHaveLength(0);
    // review 类只允许来自已复核的模块
    const unexpectedReview = run.summary.review.filter(
      (effect) => !REVIEWED_EFFECT_FILES.some((pattern) => pattern.test(effect.file)),
    );
    expect(unexpectedReview).toHaveLength(0);
    // 旧 I/O 模块不得再出现在真实副作用中
    const legacy = [...run.summary.io, ...run.summary.acceptedGlobal, ...run.summary.review].filter((effect) => /(setupAxios|backendReady)\.ts$/.test(effect.file));
    expect(legacy).toHaveLength(0);
  });

  // 静态断言：setupAxios/backendReady 不得出现在真实副作用明细中
  it('静态扫描 realSideEffects 不含 setupAxios/backendReady', () => {
    // 门面闭包明细
    const details = scan(PANEL_ENTRY);
    // 命中旧模块且有真实副作用
    const legacy = details.filter((detail) => /(setupAxios|backendReady)\.ts$/.test(detail.file) && detail.realSideEffects.length > 0);
    expect(legacy).toHaveLength(0);
  });

  // 静态断言：Monaco 配置类调用最多 1 次，模块初始化只允许已知的两处
  it('静态扫描 loader.config 至多 1 次，模块初始化仅限 Monaco 环境与初始主题', () => {
    // 面板门面扫描与分类结果
    const run = scanRun(PANEL_ENTRY);
    // 全量真实副作用
    const effects = run.details.flatMap((detail) => detail.realSideEffects);
    // loader.config 次数
    const loaderConfigCount = effects.filter((effect) => effect.kind === 'library-config').length;
    expect(loaderConfigCount).toBeLessThanOrEqual(1);
    // installMonacoEnvironment 至多一次
    const installEnvCount = run.summary.acceptedGlobal.filter(
      (effect) => effect.kind === 'module-init' && effect.callee === 'installMonacoEnvironment',
    ).length;
    expect(installEnvCount).toBeLessThanOrEqual(1);
    // 其余模块初始化只允许初始主题切换
    const unexpectedModuleInit = run.summary.review
      .filter((effect) => effect.kind === 'module-init')
      .filter(
        (effect) =>
          effect.callee !== 'ensureEditorThemeForAppearance' ||
          !/utils\/monacoSetup\.ts$/.test(effect.file),
      );
    expect(unexpectedModuleInit).toHaveLength(0);
  });

  // 静态断言：accepted-global 只允许来自 Monaco 与 I18n 已知位置
  it('accepted-global 仅来自 Monaco 与 I18n 全局注册', () => {
    // 面板门面扫描与分类结果
    const run = scanRun(PANEL_ENTRY);
    // 允许的文件后缀
    const allowed = [/i18n\/I18nContext\.tsx$/, /utils\/monacoSetup\.ts$/, /utils\/monacoEnvironment\.ts$/];
    // 越界副作用
    const unexpected = run.summary.acceptedGlobal.filter((effect) => !allowed.some((pattern) => pattern.test(effect.file)));
    expect(unexpected).toHaveLength(0);
  });
});

// 后端就绪与 axios 配置模块的窄口径动态断言
describe('backendReady / setupAxios 加载期无 I/O', () => {
  // IPC 调用记录
  const once = jest.fn();
  const invokeMessage = jest.fn();

  // 每个用例前注入 electron 桥接并清理调用记录
  beforeEach(() => {
    once.mockClear();
    invokeMessage.mockClear();
    (window as unknown as { electron?: unknown }).electron = { ipcRenderer: { once, invokeMessage }, store: { get: jest.fn() } };
  });

  // 加载 backendReady 不得注册 IPC 监听或查询
  it('require backendReady 不调用 ipcRenderer.once / invokeMessage', () => {
    jest.isolateModules(() => {
      jest.requireActual('../../../utils/backendReady');
    });
    expect(once).not.toHaveBeenCalled();
    expect(invokeMessage).not.toHaveBeenCalled();
  });

  // 加载 setupAxios 不得创建 axios 实例
  it('require setupAxios 不调用 axios.create', () => {
    // 监听 axios.create
    const createSpy = jest.spyOn(axios, 'create');
    try {
      jest.isolateModules(() => {
        jest.requireActual('../../../config/setupAxios');
      });
      expect(createSpy).not.toHaveBeenCalled();
    } finally {
      createSpy.mockRestore();
    }
  });
});
