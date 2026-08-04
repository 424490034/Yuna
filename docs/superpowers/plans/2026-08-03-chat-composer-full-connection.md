---
archived-with: 2026-08-04-chat-composer-full-connection
status: final
---
# ChatComposer Full Connection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 120-line ChatComposerAdapter stub with the full 2045-line ChatComposer, connecting all features (attachments, web search, MCP, knowledge bases, thinking, /@# quick panel, bottom toolbar) in V2ChatContent.

**Architecture:** Adapter layer (`composer/adapter/`) wraps yuan-platform hooks into ChatComposer-expected interfaces. Two new React Contexts (`ChatWriteContext`, `MessageEditingContext`) bridge the gap between ChatComposer's expected API and yuan-platform's `useChatStore`/`useAiChat`. The 48 local stubs in ChatComposer.tsx are replaced with adapter imports.

**Tech Stack:** React 19, TypeScript, Zustand, antd, styled-components

## Global Constraints

- No changes to `useChatStore` core logic
- No changes to `useAiChat` core logic
- No changes to existing `composer/toolRuntime/` modules
- No changes to existing `composer/tools/` definitions
- No changes to `AgentChatContent`'s old Inputbar
- Adapter files must be pure wrapper modules 鈥?no new business logic
- All new files go under `composer/adapter/`
- Must run `pnpm typecheck` and `pnpm lint` after each task group
- No per-task checkins 鈥?one final commit after all tasks pass + review window

---

## File Structure

### New adapter directory (26 files)

```
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/
鈹溾攢鈹€ adapter/
鈹?  鈹溾攢鈹€ index.ts                    # Barrel exports
鈹?  鈹溾攢鈹€ types.ts                    # Type mappings & conversion functions
鈹?  鈹溾攢鈹€ logger.ts                   # Logger adapter
鈹?  鈹溾攢鈹€ toast.ts                    # antd message adapter
鈹?  鈹溾攢鈹€ EventEmitter.ts             # window.dispatchEvent adapter
鈹?  鈹溾攢鈹€ useIsActiveTab.ts           # Tab visibility adapter
鈹?  鈹溾攢鈹€ getSendMessageShortcutLabel.ts  # Shortcut label adapter
鈹?  鈹溾攢鈹€ ConversationTopBarPortal.tsx # Empty portal component
鈹?  鈹溾攢鈹€ useConversationTopBarPortalLayout.ts # Portal layout adapter
鈹?  鈹溾攢鈹€ NewConversationIcon.tsx     # Icon component
鈹?  鈹溾攢鈹€ ResourceEditDialogEventHost.tsx # Empty event host
鈹?  鈹溾攢鈹€ useActiveComposerOverride.ts # Override adapter (returns null)
鈹?  鈹溾攢鈹€ useModels.ts                # Model list adapter
鈹?  鈹溾攢鈹€ useProviders.ts             # Provider list adapter
鈹?  鈹溾攢鈹€ useKnowledgeBases.ts        # Knowledge base adapter
鈹?  鈹溾攢鈹€ useCache.ts                 # Cache adapter (electron-store)
鈹?  鈹溾攢鈹€ usePreference.ts            # Preference adapter
鈹?  鈹溾攢鈹€ useTopicStreamStatus.ts     # Stream status adapter
鈹?  鈹溾攢鈹€ useTopicAwaitingApproval.ts # Approval check adapter
鈹?  鈹溾攢鈹€ useTopicMutations.ts        # Topic mutation adapter
鈹?  鈹溾攢鈹€ useAssistant.ts             # Assistant context adapter
鈹?  鈹溾攢鈹€ useCommandHandler.ts        # Command handler adapter
鈹?  鈹溾攢鈹€ modelUtils.ts               # Model utility functions
鈹?  鈹斺攢鈹€ fileUtils.ts                # File utility functions
```

### Context files (2 new)

```
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/
鈹溾攢鈹€ ChatWriteContext.tsx             # Chat write context provider
鈹溾攢鈹€ MessageEditingContext.tsx        # Message editing context provider
```

### Modified files (2)

```
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/
鈹溾攢鈹€ ChatComposer.tsx                 # Replace stubs 鈫?adapter imports
src/renderer/src/components/ai/shared/V2ChatContent/
鈹溾攢鈹€ index.tsx                        # Switch to ChatHomeComposer
```

### Deleted files (1)

```
src/renderer/src/components/ai/shared/Messages/Inputbar/composer/
鈹溾攢鈹€ ChatComposerAdapter.tsx          # No longer needed
```

## Key Interfaces

### Adapter types (types.ts)

```typescript
export interface AdapterModel {
  id: string;
  name: string;
  providerId: string;
  supportsVision: boolean;
  // ... other model fields
}

export interface AdapterProvider {
  id: string;
  name: string;
  // ... other provider fields
}

export interface AdapterKnowledgeBase {
  id: string;           // string (converted from number)
  name: string;
  // ... other knowledge base fields
}

export interface AssistantContext {
  assistant: Assistant;
  isLoading: boolean;
  model: AdapterModel | undefined;
  isModelPending: boolean;
  isModelMissing: boolean;
  setModel: (modelId: string) => void;
  updateAssistantSettings: (settings: Partial<AssistantSettings>) => void;
}

export interface Assistant {
  id: string;
  name: string;
  modelId: string;
  settings: AssistantSettings;
}

export interface AssistantSettings {
  enableWebSearch: boolean;
  reasoning_effort?: string;
  knowledgeBaseIds?: string[];
}
```

### ChatWriteContext interface

```typescript
interface ChatWriteContextValue {
  pause: () => void;
  startNewContext: () => Promise<void>;
  editMessage: (messageId: string, parts: any[]) => Promise<void>;
  forkAndResend: (messageId: string, parts: any[], options?: { reasoningEffort?: string; fastMode?: boolean }) => Promise<void>;
}
```

### MessageEditingContext interface

```typescript
interface EditingMessage {
  messageId: string;
  topicId: string;
  role: string;
  parts: any[];
  editingSessionId: number;
  lockedMentionedModels?: string[];
}

interface MessageEditingContextValue {
  editingMessage: EditingMessage | null;
  startEditing: (message: any, parts: any[], lockedModels?: string[]) => void;
  cancelEditing: () => void;
  stopEditing: () => void;
}
```

---

### Task Group 1: Adapter鍩虹妯″潡 (12 files)

**Depends on:** Nothing
**Files:** `adapter/types.ts`, `adapter/logger.ts`, `adapter/toast.ts`, `adapter/EventEmitter.ts`, `adapter/useIsActiveTab.ts`, `adapter/getSendMessageShortcutLabel.ts`, `adapter/ConversationTopBarPortal.tsx`, `adapter/useConversationTopBarPortalLayout.ts`, `adapter/NewConversationIcon.tsx`, `adapter/ResourceEditDialogEventHost.tsx`, `adapter/useActiveComposerOverride.ts`, `adapter/index.ts`

- [ ] **1.1 Create `adapter/types.ts`** 鈥?Type mappings and conversion functions

```typescript
import type { ModelCatalogItem } from '@/features/openclaw/apis/model';
import type { AIProvider } from '@/features/openclaw/apis/provider';
import type { AIKnowledge } from '@/apis/ai/knowledge';

export interface AdapterModel {
  id: string;
  name: string;
  providerId: string;
  supportsVision: boolean;
}

export interface AdapterProvider {
  id: string;
  name: string;
  // Add other fields as needed by ChatComposer
}

export interface AdapterKnowledgeBase {
  id: string;
  name: string;
}

export type ReasoningEffortOption = 'low' | 'medium' | 'high';

export function toModel(item: ModelCatalogItem): AdapterModel {
  return {
    id: item.id,
    name: item.name ?? item.id,
    providerId: item.providerId ?? item.provider ?? '',
    supportsVision: item.supportsImage ?? false,
  };
}

export function toProvider(item: AIProvider): AdapterProvider {
  return {
    id: item.id,
    name: item.name,
  };
}

export function toKnowledgeBase(item: AIKnowledge): AdapterKnowledgeBase {
  return {
    id: String(item.id),
    name: item.name,
  };
}
```

- [ ] **1.2 Create `adapter/logger.ts`**

```typescript
export const logger = {
  info: (msg: string, ...args: unknown[]) => console.log(`[ChatComposer] ${msg}`, ...args),
  warn: (msg: string, ...args: unknown[]) => console.warn(`[ChatComposer] ${msg}`, ...args),
  error: (msg: string, ...args: unknown[]) => console.error(`[ChatComposer] ${msg}`, ...args),
};
```

- [ ] **1.3 Create `adapter/toast.ts`**

```typescript
import { message } from 'antd';

export const toast = {
  error: (msg: string) => message.error(msg),
  warning: (msg: string) => message.warning(msg),
};
```

- [ ] **1.4 Create `adapter/EventEmitter.ts`**

```typescript
type Handler = (payload: unknown) => void;

export const EventEmitter = {
  emit: (event: string, payload?: unknown) => {
    window.dispatchEvent(new CustomEvent(event, { detail: payload }));
  },
  on: (event: string, handler: Handler): (() => void) => {
    const wrapper = (e: Event) => handler((e as CustomEvent).detail);
    window.addEventListener(event, wrapper);
    return () => window.removeEventListener(event, wrapper);
  },
};
```

- [ ] **1.5 Create `adapter/useIsActiveTab.ts`**

```typescript
import { useState, useEffect } from 'react';

export function useIsActiveTab(): boolean {
  const [isActive, setIsActive] = useState(true);
  useEffect(() => {
    const handler = () => setIsActive(!document.hidden);
    document.addEventListener('visibilitychange', handler);
    return () => document.removeEventListener('visibilitychange', handler);
  }, []);
  return isActive;
}
```

- [ ] **1.6 Create `adapter/getSendMessageShortcutLabel.ts`**

```typescript
export function getSendMessageShortcutLabel(): string {
  return 'Enter';
}
```

- [ ] **1.7 Create `adapter/ConversationTopBarPortal.tsx`** 鈥?Empty portal component stub

```typescript
import React from 'react';

export function ConversationTopBarPortal(): React.ReactElement | null {
  return null;
}
```

- [ ] **1.8 Create `adapter/useConversationTopBarPortalLayout.ts`**

```typescript
export function useConversationTopBarPortalLayout(): { topBarHeight: number; topBarVisible: boolean } {
  return { topBarHeight: 0, topBarVisible: false };
}
```

- [ ] **1.9 Create `adapter/NewConversationIcon.tsx`**

```typescript
import React from 'react';

export function NewConversationIcon(): React.ReactElement {
  return <span>+</span>;
}
```

- [ ] **1.10 Create `adapter/ResourceEditDialogEventHost.tsx`**

```typescript
import React from 'react';

export function ResourceEditDialogEventHost(): React.ReactElement | null {
  return null;
}
```

- [ ] **1.11 Create `adapter/useActiveComposerOverride.ts`**

```typescript
export function useActiveComposerOverride(): null {
  return null;
}
```

- [ ] **1.12 Create `adapter/index.ts`** 鈥?Barrel exports

```typescript
export * from './types';
export * from './logger';
export * from './toast';
export * from './EventEmitter';
export * from './useIsActiveTab';
export * from './getSendMessageShortcutLabel';
export * from './ConversationTopBarPortal';
export * from './useConversationTopBarPortalLayout';
export * from './NewConversationIcon';
export * from './ResourceEditDialogEventHost';
export * from './useActiveComposerOverride';
export * from './useModels';
export * from './useProviders';
export * from './useKnowledgeBases';
export * from './useCache';
export * from './usePreference';
export * from './useTopicStreamStatus';
export * from './useTopicAwaitingApproval';
export * from './useTopicMutations';
export * from './useAssistant';
export * from './useCommandHandler';
export * from './modelUtils';
export * from './fileUtils';
```

- [ ] **1.13 Verify:** Run `pnpm typecheck` on the adapter directory

```bash
cd d:\code\me\yuan-platform && npx tsc --noEmit --pretty 2>&1 | head -30
```

---

### Task Group 2: Adapter鏁版嵁閫傞厤灞?(10 hooks)

**Depends on:** Task Group 1 (types.ts)
**Files:** `adapter/useModels.ts`, `adapter/useProviders.ts`, `adapter/useKnowledgeBases.ts`, `adapter/useCache.ts`, `adapter/usePreference.ts`, `adapter/useTopicStreamStatus.ts`, `adapter/useTopicAwaitingApproval.ts`, `adapter/useTopicMutations.ts`, `adapter/useAssistant.ts`, `adapter/useCommandHandler.ts`

- [ ] **2.1 Create `adapter/useModels.ts`**

```typescript
import { useModelsCatalog, type ModelCatalogItem } from '@/features/openclaw/apis/model';
import { toModel, type AdapterModel } from './types';

export function useModels(): { models: AdapterModel[]; isLoading: boolean } {
  const { data, loading } = useModelsCatalog();
  const models = (data?.result ?? []).map(toModel);
  return { models, isLoading: loading };
}
```

- [ ] **2.2 Create `adapter/useProviders.ts`**

```typescript
import { useProviderList } from '@/features/openclaw/apis/provider';
import { toProvider, type AdapterProvider } from './types';

export function useProviders(): { providers: AdapterProvider[]; isLoading: boolean } {
  const { data, loading } = useProviderList();
  const providers = (data?.result ?? []).map(toProvider);
  return { providers, isLoading: loading };
}
```

- [ ] **2.3 Create `adapter/useKnowledgeBases.ts`**

```typescript
import { useAIKnowledgeList } from '@/apis/ai/knowledge';
import { toKnowledgeBase, type AdapterKnowledgeBase } from './types';

export function useKnowledgeBases(): { bases: AdapterKnowledgeBase[]; isLoading: boolean } {
  const { data, loading } = useAIKnowledgeList();
  const bases = (data?.result ?? []).map(toKnowledgeBase);
  return { bases, isLoading: loading };
}
```

- [ ] **2.4 Create `adapter/useCache.ts`**

```typescript
import { useElectronStoreValue } from '@/hooks/useElectronStoreValue';

export function useCache<T = unknown>(key: string): [T | undefined, (value: T) => void] {
  return useElectronStoreValue(key);
}
```

- [ ] **2.5 Create `adapter/usePreference.ts`**

```typescript
import { useElectronStoreValue } from '@/hooks/useElectronStoreValue';

export function usePreference<T = unknown>(key: string): T | undefined {
  const [value] = useElectronStoreValue<T>(key);
  return value;
}
```

- [ ] **2.6 Create `adapter/useTopicStreamStatus.ts`**

```typescript
import { useState, useCallback, useRef } from 'react';
import { useChatStore } from '@/features/openclaw/stores/chat';

export function useTopicStreamStatus(scopeKey: string): { isPending: boolean; isFulfilled: boolean; markSeen: () => void } {
  const sending = useChatStore((s) => s.sending);
  const [seen, setSeen] = useState(false);
  const markSeen = useCallback(() => setSeen(true), []);
  const isFulfilled = !sending && seen;
  return { isPending: sending, isFulfilled, markSeen };
}
```

- [ ] **2.7 Create `adapter/useTopicAwaitingApproval.ts`**

```typescript
import { useAiChat } from '@/components/ai/shared/hooks/useAiChat';

export function useTopicAwaitingApproval(): boolean {
  const { pendingApprovals } = useAiChat();
  return (pendingApprovals?.length ?? 0) > 0;
}
```

- [ ] **2.8 Create `adapter/useTopicMutations.ts`**

```typescript
import { useCallback } from 'react';
import { useChatStore } from '@/features/openclaw/stores/chat';

export function useTopicMutations() {
  const updateTopic = useChatStore((s) => s.updateTopic);

  const updateAssistantId = useCallback((topicId: string, assistantId: string) => {
    updateTopic(topicId, { assistantId });
  }, [updateTopic]);

  return { updateAssistantId };
}
```

- [ ] **2.9 Create `adapter/useAssistant.ts`**

```typescript
import { useMemo, useCallback } from 'react';
import { useFeatureAgentConfig } from '@/hooks/useFeatureAgentConfig';
import { useModelsCatalog } from '@/features/openclaw/apis/model';
import { toModel, type AdapterModel, type AssistantContext, type AssistantSettings } from './types';

export function useAssistant(agentId: string): AssistantContext {
  const { config, updateConfig, loading } = useFeatureAgentConfig(agentId);
  const { data: modelsData } = useModelsCatalog();
  const models = (modelsData?.result ?? []).map(toModel);

  const model = useMemo(() => {
    if (!config?.modelId) return undefined;
    return models.find((m) => m.id === config.modelId);
  }, [config?.modelId, models]);

  const setModel = useCallback((modelId: string) => {
    updateConfig({ modelId });
  }, [updateConfig]);

  const updateAssistantSettings = useCallback((settings: Partial<AssistantSettings>) => {
    updateConfig(settings);
  }, [updateConfig]);

  return {
    assistant: config ? { id: agentId, name: config.name ?? '', modelId: config.modelId ?? '', settings: config as unknown as AssistantSettings } : undefined as any,
    isLoading: loading,
    model,
    isModelPending: loading,
    isModelMissing: !model && !loading,
    setModel,
    updateAssistantSettings,
  };
}
```

- [ ] **2.10 Create `adapter/useCommandHandler.ts`**

```typescript
import { useEffect } from 'react';

export function useCommandHandler(command: string, handler: () => void): void {
  useEffect(() => {
    const wrapper = () => handler();
    window.addEventListener(command, wrapper);
    return () => window.removeEventListener(command, wrapper);
  }, [command, handler]);
}
```

- [ ] **2.11 Verify:** Run `pnpm typecheck`

---

### Task Group 3: Adapter宸ュ叿鍑芥暟 (2 files)

**Depends on:** Task Group 1 (types.ts)
**Files:** `adapter/modelUtils.ts`, `adapter/fileUtils.ts`

- [ ] **3.1 Create `adapter/modelUtils.ts`**

```typescript
import { type AdapterModel } from './types';

export function canModelUseAssistantWebSearch(model: AdapterModel | undefined): boolean {
  return model?.providerId === 'openai';
}

export function isGPT5SeriesReasoningModel(_model: AdapterModel | undefined): boolean {
  return false;
}

export function isOpenAIWebSearchModel(_model: AdapterModel | undefined): boolean {
  return false;
}

export function resolveReasoningEffortForModel(_model: AdapterModel | undefined, _effort: string): string {
  return _effort;
}

export function canEditAssistantMessageParts(_parts: unknown[]): boolean {
  return true;
}

export function getKnowledgeBaseIdsFromParts(parts: unknown[]): string[] {
  return parts
    .filter((p: any) => p.type === 'knowledge_scope' || p.attrs?.knowledgeBaseIds)
    .flatMap((p: any) => p.attrs?.knowledgeBaseIds ?? [p.attrs?.knowledgeBaseId].filter(Boolean));
}

export function withKnowledgeScopePart(parts: unknown[], _knowledgeBaseIds: string[]): unknown[] {
  return parts;
}
```

- [ ] **3.2 Create `adapter/fileUtils.ts`**

```typescript
export function buildFilePartsForAttachments(_attachments: unknown[]): unknown[] {
  return [];
}

export function withComposerFilePartMeta(parts: unknown[]): unknown[] {
  return parts;
}

export function createComposerUserMessageParts(text: string, _parts: unknown[]): unknown[] {
  return [{ type: 'text', text }];
}

export function trimComposerDraftBoundaryBlankLines(text: string): string {
  return text.trim();
}
```

- [ ] **3.3 Verify:** Run `pnpm typecheck`

---

### Task Group 4: Context鍒涘缓 (2 files)

**Depends on:** Task Group 1-3
**Files:** `ChatWriteContext.tsx`, `MessageEditingContext.tsx`

- [ ] **4.1 Create `ChatWriteContext.tsx`**

```typescript
import React, { createContext, useContext, useCallback, useMemo } from 'react';
import { useChatStore } from '@/features/openclaw/stores/chat';
import { useAiChat } from '@/components/ai/shared/hooks/useAiChat';

interface ChatWriteContextValue {
  pause: () => void;
  startNewContext: () => Promise<void>;
  editMessage: (messageId: string, parts: any[]) => Promise<void>;
  forkAndResend: (messageId: string, parts: any[], options?: { reasoningEffort?: string; fastMode?: boolean }) => Promise<void>;
}

const ChatWriteCtx = createContext<ChatWriteContextValue | null>(null);

export function ChatWriteProvider({ children }: { children: React.ReactNode }) {
  const abortRun = useChatStore((s) => s.abortRun);
  const newSession = useChatStore((s) => s.newSession);
  const { sendMessage } = useAiChat();

  const pause = useCallback(() => {
    abortRun();
  }, [abortRun]);

  const startNewContext = useCallback(async () => {
    await newSession();
  }, [newSession]);

  const editMessage = useCallback(async (_messageId: string, _parts: any[]) => {
    // Placeholder 鈥?will be wired to useChatStore message replacement
  }, []);

  const forkAndResend = useCallback(async (_messageId: string, parts: any[], options?: { reasoningEffort?: string; fastMode?: boolean }) => {
    const text = parts.find((p: any) => p.type === 'text')?.text ?? '';
    await sendMessage({ text, reasoningEffort: options?.reasoningEffort, fastMode: options?.fastMode });
  }, [sendMessage]);

  const value = useMemo(() => ({ pause, startNewContext, editMessage, forkAndResend }), [pause, startNewContext, editMessage, forkAndResend]);

  return <ChatWriteCtx.Provider value={value}>{children}</ChatWriteCtx.Provider>;
}

export function useChatWrite(): ChatWriteContextValue {
  const ctx = useContext(ChatWriteCtx);
  if (!ctx) throw new Error('useChatWrite must be used within ChatWriteProvider');
  return ctx;
}
```

- [ ] **4.2 Create `MessageEditingContext.tsx`**

```typescript
import React, { createContext, useContext, useState, useCallback, useMemo, useRef } from 'react';

interface EditingMessage {
  messageId: string;
  topicId: string;
  role: string;
  parts: any[];
  editingSessionId: number;
  lockedMentionedModels?: string[];
}

interface MessageEditingContextValue {
  editingMessage: EditingMessage | null;
  startEditing: (message: any, parts: any[], lockedModels?: string[]) => void;
  cancelEditing: () => void;
  stopEditing: () => void;
}

const MessageEditingCtx = createContext<MessageEditingContextValue | null>(null);

export function MessageEditingProvider({ children }: { children: React.ReactNode }) {
  const [editingMessage, setEditingMessage] = useState<EditingMessage | null>(null);
  const sessionIdRef = useRef(0);

  const startEditing = useCallback((message: any, parts: any[], lockedModels?: string[]) => {
    sessionIdRef.current += 1;
    setEditingMessage({
      messageId: message.id ?? message.messageId,
      topicId: message.topicId ?? '',
      role: message.role ?? 'user',
      parts,
      editingSessionId: sessionIdRef.current,
      lockedMentionedModels: lockedModels,
    });
  }, []);

  const cancelEditing = useCallback(() => setEditingMessage(null), []);
  const stopEditing = useCallback(() => setEditingMessage(null), []);

  const value = useMemo(() => ({ editingMessage, startEditing, cancelEditing, stopEditing }), [editingMessage, startEditing, cancelEditing, stopEditing]);

  return <MessageEditingCtx.Provider value={value}>{children}</MessageEditingCtx.Provider>;
}

export function useMessageEditing(): MessageEditingContextValue {
  const ctx = useContext(MessageEditingCtx);
  if (!ctx) throw new Error('useMessageEditing must be used within MessageEditingProvider');
  return ctx;
}
```

- [ ] **4.3 Verify:** Run `pnpm typecheck`

---

### Task Group 5: ChatComposer.tsx stub鏇挎崲

**Depends on:** Task Group 4
**Files:** `variants/ChatComposer.tsx`

- [ ] **5.1 Read ChatComposer.tsx stub section (L87-L415)** to identify all imports to replace

```bash
cd d:\code\me\yuan-platform && sed -n '87,415p' src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/ChatComposer.tsx
```

- [ ] **5.2 Replace all stub imports with adapter imports**

Replace the 48 local stub definitions with imports from `../../adapter`:

```typescript
// Replace local stubs with adapter imports
import { logger } from '../../adapter';
import { toast } from '../../adapter';
import { EventEmitter } from '../../adapter';
import { useIsActiveTab } from '../../adapter';
import { getSendMessageShortcutLabel } from '../../adapter';
import { ConversationTopBarPortal } from '../../adapter';
import { useConversationTopBarPortalLayout } from '../../adapter';
import { NewConversationIcon } from '../../adapter';
import { ResourceEditDialogEventHost } from '../../adapter';
import { useActiveComposerOverride } from '../../adapter';
import { useModels } from '../../adapter';
import { useProviders } from '../../adapter';
import { useKnowledgeBases } from '../../adapter';
import { useCache } from '../../adapter';
import { usePreference } from '../../adapter';
import { useTopicStreamStatus } from '../../adapter';
import { useTopicAwaitingApproval } from '../../adapter';
import { useTopicMutations } from '../../adapter';
import { useAssistant } from '../../adapter';
import { useCommandHandler } from '../../adapter';
import { canModelUseAssistantWebSearch, isGPT5SeriesReasoningModel, isOpenAIWebSearchModel, resolveReasoningEffortForModel, canEditAssistantMessageParts, getKnowledgeBaseIdsFromParts, withKnowledgeScopePart } from '../../adapter';
import { buildFilePartsForAttachments, withComposerFilePartMeta, createComposerUserMessageParts, trimComposerDraftBoundaryBlankLines } from '../../adapter';
import { ChatWriteProvider, useChatWrite } from '../../ChatWriteContext';
import { MessageEditingProvider, useMessageEditing } from '../../MessageEditingContext';
```

- [ ] **5.3 Delete the entire stub section** (originally L87-L415, lines will shift after deletion)

Delete the block that starts with `// 鈹€鈹€ Local stub implementations 鈹€鈹€` and ends before the component body.

- [ ] **5.4 Verify:** Run `pnpm typecheck` on ChatComposer.tsx

```bash
cd d:\code\me\yuan-platform && npx tsc --noEmit --pretty 2>&1 | grep -E "ChatComposer|adapter|error" | head -20
```

---

### Task Group 6: V2ChatContent鎺ュ叆

**Depends on:** Task Group 5
**Files:** `V2ChatContent/index.tsx`

- [ ] **6.1 Read V2ChatContent/index.tsx** to understand current ChatComposerAdapter usage

```bash
cd d:\code\me\yuan-platform && grep -n "ChatComposerAdapter\|ChatComposer\|composer" src/renderer/src/components/ai/shared/V2ChatContent/index.tsx
```

- [ ] **6.2 Replace ChatComposerAdapter with ChatHomeComposer**

Replace the import and usage:

```typescript
// Before:
import { ChatComposerAdapter } from '../Messages/Inputbar/composer/ChatComposerAdapter';

// After:
import { ChatHomeComposer } from '../Messages/Inputbar/composer/variants/ChatComposer';
import { ChatWriteProvider } from '../Messages/Inputbar/composer/ChatWriteContext';
```

Replace the JSX:

```tsx
// Before:
<ChatComposerAdapter
  onSubmit={handleSendDraft}
  onStop={handleStop}
  isGenerating={isStreaming}
  disabled={!currentSession}
  placeholder={inputPlaceholder}
/>

// After:
<ChatWriteProvider>
  <ChatHomeComposer
    onSend={handleSendDraft}
    onStop={handleStop}
    isGenerating={isStreaming}
    disabled={!currentSession}
    placeholder={inputPlaceholder}
    onNewTopic={handleNewTopic}
    onCreateEmptyTopic={handleCreateEmptyTopic}
    onDraftAssistantChange={handleDraftAssistantChange}
  />
</ChatWriteProvider>
```

- [ ] **6.3 Adjust `handleSendDraft` callback signature**

```typescript
// Before:
const handleSendDraft = useCallback(async (payload: SendMessagePayload) => {
  const { text, tokens } = payload;
  await sendMessage({ text });
}, [sendMessage]);

// After:
const handleSendDraft = useCallback(async (text: string, options?: { 
  mentionedModels?: string[]; 
  userMessageParts?: any[]; 
  reasoningEffort?: string; 
  fastMode?: boolean 
}) => {
  await sendMessage({ text, reasoningEffort: options?.reasoningEffort, fastMode: options?.fastMode });
}, [sendMessage]);
```

- [ ] **6.4 Add new callbacks**

```typescript
const handleNewTopic = useCallback(() => {
  newSession();
}, [newSession]);

const handleCreateEmptyTopic = useCallback(() => {
  newSession();
}, [newSession]);

const handleDraftAssistantChange = useCallback((_assistantId: string) => {
  // no-op for now
}, []);
```

- [ ] **6.5 Verify:** Run `pnpm typecheck` and `pnpm lint`

---

### Task Group 7: 鏃dapter娓呯悊

**Depends on:** Task Group 6
**Files:** `ChatComposerAdapter.tsx`

- [ ] **7.1 Confirm no references to ChatComposerAdapter**

```bash
cd d:\code\me\yuan-platform && rg "ChatComposerAdapter" src/ --type ts --type tsx
```

Expected: no results (except the file itself).

- [ ] **7.2 Delete ChatComposerAdapter.tsx**

```bash
rm "src/renderer/src/components/ai/shared/Messages/Inputbar/composer/ChatComposerAdapter.tsx"
```

- [ ] **7.3 Run full verification**

```bash
pnpm typecheck && pnpm lint
```

---

### Task Group 8: 涓氬姟鎺ュ叆閫昏緫妫€鏌?
**Depends on:** Task Group 7

- [ ] **8.1 Adapter灞傛帴鍙ｅ绾︽鏌?*

```bash
cd d:\code\me\yuan-platform
# Check useAssistant returns correct shape
rg "export function useAssistant" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/useAssistant.ts
# Check useTopicStreamStatus returns correct shape
rg "export function useTopicStreamStatus" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/useTopicStreamStatus.ts
```

- [ ] **8.2 绫诲瀷杞崲姝ｇ‘鎬ф鏌?*

```bash
cd d:\code\me\yuan-platform
# Check toKnowledgeBase returns string id
rg "toKnowledgeBase" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/types.ts
# Check empty handling
rg "data\?\..*result \?\? \[\]" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/adapter/useKnowledgeBases.ts
```

- [ ] **8.3 ChatWriteContext缁戝畾妫€鏌?*

```bash
cd d:\code\me\yuan-platform
rg "abortRun" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/ChatWriteContext.tsx
rg "newSession" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/ChatWriteContext.tsx
```

- [ ] **8.4 MessageEditingContext閫氫俊妫€鏌?*

```bash
cd d:\code\me\yuan-platform
rg "startEditing" src/renderer/src/components/ai/shared/Messages/Inputbar/composer/MessageEditingContext.tsx
```

- [ ] **8.5 V2ChatContent鍥炶皟绛惧悕鍖归厤妫€鏌?*

```bash
cd d:\code\me\yuan-platform
rg "handleSendDraft" src/renderer/src/components/ai/shared/V2ChatContent/index.tsx
```

- [ ] **8.6 鍙戦€乸ayload瀹屾暣鎬ф鏌?*

Verify the sendMessage payload includes all fields (attachments, webSearch, knowledgeBaseIds, reasoningEffort).

- [ ] **8.7 鍥炲綊妫€鏌?*

```bash
cd d:\code\me\yuan-platform
# Verify AgentChatContent still uses old Inputbar
rg "Inputbar" src/renderer/src/components/ai/shared/AgentChatContent/ --type tsx
# Verify no remaining ChatComposerAdapter references
rg "ChatComposerAdapter" src/ --type ts --type tsx
```

Expected: AgentChatContent still references old Inputbar, ChatComposerAdapter has no remaining references.

---

### Task Group 9: 鏈€缁堥獙璇佷笌鎻愪氦

**Depends on:** Task Group 8

- [ ] **9.1 Full typecheck**

```bash
cd d:\code\me\yuan-platform && pnpm typecheck 2>&1
```

- [ ] **9.2 Full lint**

```bash
cd d:\code\me\yuan-platform && pnpm lint 2>&1
```

- [ ] **9.3 Record base-ref**

```bash
cd d:\code\me\yuan-platform && git rev-parse HEAD
```

- [ ] **9.4 Final build commit** (after review window passes)

```
Commit message:
feat(chat-composer): 鎺ラ€氬畬鏁碈hatComposer锛屾浛鎹hatComposerAdapter

- 鍒涘缓 adapter/ 鐩綍锛屽疄鐜?26 涓€傞厤妯″潡鍖呰 yuan-platform hooks
- 鍒涘缓 ChatWriteContext + MessageEditingContext 涓や釜 Context
- 鏇挎崲 ChatComposer.tsx 鐨?48 涓湰鍦?stub 涓?adapter 瀵煎叆
- V2ChatContent 鏀圭敤 ChatHomeComposer + ChatWriteProvider
- 鍒犻櫎 ChatComposerAdapter.tsx锛?20 琛屾渶灏忓３锛?- 鏂板涓氬姟鎺ュ叆閫昏緫妫€鏌ワ紙7 椤癸級
```