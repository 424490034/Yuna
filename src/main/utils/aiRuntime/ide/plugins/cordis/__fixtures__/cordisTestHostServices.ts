/**
 * cordisTestHostServices — 官方能力服务的测试桩导入器。
 *
 * jest 沙箱未开启 ESM 支持，无法加载官方纯 ESM 服务包；
 * 本夹具提供与官方构造函数同形状的最小实现，仅用于验证挂载时序与注入面，
 * 真实服务行为由 Electron 端到端验收覆盖。
 */
import type { DshHostServiceImporter } from '../cordisRuntime.types';

/** 测试用系统提示词段 */
interface StubPromptSection {
  /** 段名 */
  name: string;
  /** 段文本 */
  text: string;
}

/**
 * 造一个在构造时 ctx.provide 自身的最小服务类
 *
 * @param serviceName 服务名
 * @returns 服务类
 */
function makeServiceStub(serviceName: string) {
  return class ServiceStub {
    /** 挂载到的服务名（断言用） */
    readonly providedName: string;

    /**
     * 构造即注册服务（与 cordis Service 行为一致）
     *
     * @param ctx 宿主 Context
     */
    constructor(ctx: { provide: (name: string, value: unknown) => void }) {
      this.providedName = serviceName;
      ctx.provide(serviceName, this);
    }
  };
}

/** 系统提示词服务桩（记录 section 注册，assemble 返回已注册段） */
class SystemPromptStub extends makeServiceStub('systemPrompt') {
  /** 已注册段 */
  private readonly sections: StubPromptSection[] = [];

  /**
   * 接住配置参数（与官方构造函数签名一致）
   *
   * @param ctx 宿主 Context
   * @param _config 服务配置
   */
  constructor(
    ctx: { provide: (name: string, value: unknown) => void },
    _config: Record<string, unknown>,
  ) {
    super(ctx);
  }

  /**
   * 注册一段提示词
   *
   * @param section 段定义
   * @returns 取消注册函数
   */
  section(section: StubPromptSection): () => void {
    this.sections.push(section);
    return () => {
      const index = this.sections.indexOf(section);
      if (index >= 0) {
        this.sections.splice(index, 1);
      }
    };
  }

  /**
   * 装配提示词段（只返回已注册段）
   *
   * @returns 装配结果
   */
  async assemble(): Promise<{ sections: StubPromptSection[] }> {
    return { sections: [...this.sections] };
  }
}

/** 官方能力服务导入器桩 */
export const testHostServiceImporter: DshHostServiceImporter = async () => ({
  invariants: { default: makeServiceStub('invariants') },
  sessionProjection: { default: makeServiceStub('sessionProjections') },
  systemPrompt: { default: SystemPromptStub },
  sessions: { default: makeServiceStub('sessions') },
  agents: { default: makeServiceStub('agents') },
  goals: { default: makeServiceStub('goals') },
  llm: { default: makeServiceStub('llm') },
  subagents: { default: makeServiceStub('subagents') },
  attachmentLocal: { default: makeServiceStub('attachments') },
  credentials: { default: makeServiceStub('credentials') },
  settings: { default: makeServiceStub('settings') },
  sessionPersistence: { default: makeServiceStub('sessionPersistence') },
  sessionQuery: { default: makeServiceStub('sessionQuery') },
  tokenMeter: { default: makeServiceStub('tokenMeter') },
  compaction: { default: makeServiceStub('compaction') },
  toolResultPruner: { default: makeServiceStub('toolResultPruner') },
  sandbox: { default: makeServiceStub('sandbox') },
  authorization: { default: makeServiceStub('authorization') },
  // info 新版线以 ptcRuntime 取代 codeRuntime，夹具按新版形态提供
  ptcRuntime: { default: makeServiceStub('ptcRuntime') },
  deepseekLlmApiExtensions: { default: makeServiceStub('deepseekLlmApiExtensions') },
});
