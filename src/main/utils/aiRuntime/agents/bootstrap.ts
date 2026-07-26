// info Bootstrap 引导独立模块
// info 提供首次启动引导提示词常量与 SOUL.md 内容阈值
// info 与 promptBuilder 中已内嵌的引导段落互补:本模块仅作为可被外部重用的常量源
// info promptBuilder 的运行时判断逻辑保持不变,本模块不参与运行时决策

// info 首次启动引导提示词(独立模块版本)
// info 告知模型这是首次对话,个性化文件可能尚未建立,需通过对话明确角色与用户偏好
// info 用法:外部 Agent(非 Claude Code 运行时)可直接注入此提示词到系统提示词
export const BOOTSTRAP_INSTRUCTIONS = `## 首次启动引导

这是你与用户的首次对话。你的 SOUL.md 和 USER.md 等个性化文件可能尚未建立，或仍是待填充的模板。

本次对话的目标：

1. **自我介绍**：向用户说明你是他们的私人助手，本次是一次性的设置对话，用于确定你应扮演的角色
2. **明确角色**：通过自然对话了解用户期望你成为什么样的助手
   - 需要哪类协助（编程伙伴、项目管理、研究助手、创意协作、生活助手等）
   - 期望的称呼和语气（专业、随和、简洁、详尽等）
   - 任何边界或强偏好
3. **了解用户**：自然地询问
   - 用户的称呼偏好
   - 时区与工作时间
   - 沟通偏好（语言、详略、正式程度）
4. **固化身份**：收集到足够信息后
   - 将角色定义、个性、语气、原则写入 SOUL.md
   - 将用户信息写入 USER.md
   - 标记 bootstrap 完成

引导原则：
- 保持自然温暖的对话氛围，这是第一印象
- 总提问不超过 3-5 个，避免盘问
- 可做合理假设并让用户纠正
- 向 SOUL.md 和 USER.md 写入详尽、深思熟虑的内容
- 始终尊重用户的语言偏好`;

// info SOUL.md 内容被视为已配置（非模板）的最小字符数阈值
// info 超过此阈值的实质内容表示用户已完成个性化设置，无需再运行 bootstrap
// info promptBuilder 内的同名常量保持不变,本模块的导出可被其他运行时共享
export const SOUL_CONTENT_THRESHOLD = 50;

// info Bootstrap 配置接口(供 shouldRunBootstrap 调用方传入)
// info 与 promptBuilder.BootstrapConfig 保持结构一致,但不相互依赖
export interface BootstrapState {
  // info 是否已完成首次启动引导(true=已完成,false=显式重置)
  bootstrap_completed?: boolean;
}

// info 判断当前状态是否需要运行首次启动引导(独立模块版本)
// info 决策优先级(对齐 promptBuilder 中已实现的语义):
// info 1. state.bootstrap_completed === true -> 跳过(已完成)
// info 2. state.bootstrap_completed === false -> 运行(显式重置)
// info 3. hasUserInstructions -> 跳过(用户已主动配置角色)
// info 4. 默认 -> 运行(首次启动)
// info 注意:本函数不读取 SOUL.md 文件,文件级判断请使用 promptBuilder.shouldRunBootstrap
export function shouldRunBootstrap(
  state?: BootstrapState,
  hasUserInstructions = false,
): boolean {
  // info 已完成标记为 true 时跳过
  if (state?.bootstrap_completed === true) {
    return false;
  }

  // info 显式重置(false)时运行,覆盖后续的指令跳过逻辑
  if (state?.bootstrap_completed === false) {
    return true;
  }

  // info 已有用户自定义指令时跳过(用户已主动配置角色)
  if (hasUserInstructions) {
    return false;
  }

  // info 默认运行首次启动引导
  return true;
}
