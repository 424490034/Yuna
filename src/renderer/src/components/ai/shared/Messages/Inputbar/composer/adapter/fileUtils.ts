import type { CherryMessagePart } from '../variants/chat/messageEditingDraft';
import type { ComposerSerializedDraft } from '../types';

// Mock file part builder — placeholder, will be wired to real file handling
export function buildFilePartsForAttachments(_attachments: unknown[]): CherryMessagePart[] {
  return [];
}

// Apply file metadata to a file part
export function withComposerFilePartMeta(part: CherryMessagePart, _file: unknown): CherryMessagePart {
  return part;
}

// Create user message parts from a draft
export function createComposerUserMessageParts(draft: ComposerSerializedDraft): CherryMessagePart[] {
  return [{ type: 'text', text: draft.text } as CherryMessagePart];
}

// Trim blank lines from the beginning and end of a draft
export function trimComposerDraftBoundaryBlankLines(draft: ComposerSerializedDraft): ComposerSerializedDraft {
  return {
    ...draft,
    text: draft.text.trim(),
  };
}

// Wrap message parts with knowledge base scope
export function withKnowledgeScopePart(parts: CherryMessagePart[], _knowledgeBaseIds: string[]): CherryMessagePart[] {
  return parts;
}