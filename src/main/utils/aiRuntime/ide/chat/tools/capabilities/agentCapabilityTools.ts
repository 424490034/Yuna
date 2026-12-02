/**
 * agentCapabilityTools — Agent 能力工具统一装配
 *
 * 口径：按注册计划从语音与本地模型工厂取工具，未启用项不进入工具面。
 */

import type { ToolSet } from 'ai';
import type { AgentCapabilityToolPlan } from './agentCapabilityToolPlan';
import {
  createSemanticSearchCapabilityToolEntry,
  createOcrCapabilityToolEntry,
  type OcrToolDeps,
  type SemanticSearchToolDeps,
} from './localModelCapabilityTools';
import {
  createVoiceCapabilityToolEntries,
  type VoiceToolDeps,
} from './voiceCapabilityTools';

/** 能力工具描述 */
export interface AgentCapabilityToolDescriptions {
  /** 转写 */
  transcribe: string;
  /** 合成 */
  speak: string;
  /** OCR */
  ocr: string;
  /** 语义检索 */
  semanticSearch: string;
}

/** 能力工具依赖 */
export interface AgentCapabilityToolDeps {
  /** 语音 */
  voice: VoiceToolDeps;
  /** OCR */
  ocr: OcrToolDeps;
  /** 语义检索 */
  semantic: SemanticSearchToolDeps;
}

/** 按注册计划装配四项工具 */
export function buildAgentCapabilityTools(input: {
  plan: AgentCapabilityToolPlan;
  descriptions: AgentCapabilityToolDescriptions;
  deps: AgentCapabilityToolDeps;
}): ToolSet {
  const tools: ToolSet = {};
  if (input.plan.transcribe || input.plan.speak) {
    const voice = createVoiceCapabilityToolEntries(input.deps.voice, {
      transcribe: input.descriptions.transcribe,
      speak: input.descriptions.speak,
    });
    if (input.plan.transcribe) {
      tools.transcribe = voice.transcribe;
    }
    if (input.plan.speak) {
      tools.speak = voice.speak;
    }
  }
  if (input.plan.ocr) {
    tools.ocr = createOcrCapabilityToolEntry(
      input.deps.ocr,
      input.descriptions.ocr,
    );
  }
  if (input.plan.semanticSearch) {
    tools.semantic_search = createSemanticSearchCapabilityToolEntry(
      input.deps.semantic,
      input.descriptions.semanticSearch,
    );
  }
  return tools;
}
