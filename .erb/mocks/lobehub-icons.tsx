// info 品牌图标 stub —— 仅供 jest 测试环境使用，替代 ESM-only 的 @lobehub/icons
// info @lobehub/icons 无 CJS 构建，jest 无法转换（见 AGENTS.md Never 规则之外的最小侵入方案）
// info 生产构建（vite）使用真实包，本文件不参与打包；组件不消费 props，仅需渲染不崩
import type { FC } from 'react';

// info Claude Code 品牌图标 stub
export const ClaudeCode: FC = () => <span data-testid="lobe-brand-icon" />;

// info Codex 品牌图标 stub
export const Codex: FC = () => <span data-testid="lobe-brand-icon" />;

// info Gemini CLI 品牌图标 stub
export const GeminiCLI: FC = () => <span data-testid="lobe-brand-icon" />;

// info OpenCode 品牌图标 stub
export const OpenCode: FC = () => <span data-testid="lobe-brand-icon" />;

// info Qwen 品牌图标 stub
export const Qwen: FC = () => <span data-testid="lobe-brand-icon" />;

// info Kimi 品牌图标 stub
export const Kimi: FC = () => <span data-testid="lobe-brand-icon" />;

// info Qoder 品牌图标 stub
export const Qoder: FC = () => <span data-testid="lobe-brand-icon" />;

// info GitHub Copilot 品牌图标 stub
export const GithubCopilot: FC = () => <span data-testid="lobe-brand-icon" />;

// info Pi 品牌图标 stub
export const Pi: FC = () => <span data-testid="lobe-brand-icon" />;

// info DeepSeek 品牌图标 stub
export const DeepSeek: FC = () => <span data-testid="lobe-brand-icon" />;

// info OpenClaw 品牌图标 stub
export const OpenClaw: FC = () => <span data-testid="lobe-brand-icon" />;
