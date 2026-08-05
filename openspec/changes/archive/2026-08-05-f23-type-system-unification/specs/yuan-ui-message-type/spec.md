## ADDED Requirements

### Requirement: YuanUIMessage extends UIMessage generic

`YuanUIMessage` SHALL be redefined as extending `UIMessage<YuanUIMessageMetadata, YuanDataPartTypes, UITools>` from the `ai` SDK, with `content`, `createdAt`, `updatedAt` as additional extended fields.

The `metadata` field SHALL remain populated at runtime but SHALL be optional in the type signature (matching `UIMessage`'s `metadata?: METADATA`).

#### Scenario: YuanUIMessage is assignable to UIMessage
- **WHEN** a `YuanUIMessage` value is assigned to a variable typed as `UIMessage<YuanUIMessageMetadata, YuanDataPartTypes, UITools>`
- **THEN** the assignment SHALL succeed without any type assertion (`as`)

#### Scenario: Extra fields remain accessible
- **WHEN** code accesses `message.content`, `message.createdAt`, or `message.updatedAt` on a `YuanUIMessage` value
- **THEN** these fields SHALL be available with their correct types (`string`, `number`, `number`)

### Requirement: YuanDataPartTypes defines custom part types

A `YuanDataPartTypes` extending `UIDataTypes` SHALL be defined to register custom part types (`SubagentPart`, `DataAgentTaskEventPart`, `DataTranslationPart`) as data part types.

#### Scenario: Custom parts are registered in UIMessagePart union
- **WHEN** `UIMessagePart<YuanDataPartTypes, UITools>` is evaluated
- **THEN** it SHALL include `DataUIPart<YuanDataPartTypes>` for the custom data part types

### Requirement: Part type compat guards centralize legacy access

Type guard functions SHALL be provided for each custom part (`isErrorPart`, `isCitationPart`, `isSubagentPart`, `isAgentTaskPart`, `isKnowledgeRefPart`, `isToolCallPart`, `isToolResultPart`, `isTranslationPart`) that narrow `YuanMessagePart` to the specific part type while matching both legacy and new discriminator strings. A unified `getPartTimestamp(part)` accessor SHALL read timestamps from either the `data` payload or the legacy top-level field.

#### Scenario: isErrorPart matches new discriminator
- **WHEN** `isErrorPart(part)` is called with a part having `type === 'data-error'`
- **THEN** it SHALL return `true` and narrow the part type to `ErrorPart`

#### Scenario: isErrorPart matches legacy discriminator
- **WHEN** `isErrorPart(part)` is called with a legacy part having `type === 'error'`
- **THEN** it SHALL return `true` (bridging persisted data)

#### Scenario: getPartTimestamp reads data payload
- **WHEN** `getPartTimestamp(part)` is called with a data part whose `data.timestamp` is `123`
- **THEN** it SHALL return `123`

#### Scenario: getPartTimestamp reads legacy field
- **WHEN** `getPartTimestamp(part)` is called with a legacy part whose top-level `timestamp` is `456`
- **THEN** it SHALL return `456`

### Requirement: ChatTransport uses YuanUIMessage generic

`ChatTransport<YuanUIMessage>` SHALL be used instead of `ChatTransport<UIMessage>`.

#### Scenario: ChatTransport accepts YuanUIMessage directly
- **WHEN** `transport.sendMessages({ messages: uiMessages })` is called with `uiMessages: YuanUIMessage[]`
- **THEN** the call SHALL type-check without any assertion

### Requirement: Zero as unknown as assertions remain

All existing `as unknown as` assertions in `useExecutionOverlay.ts`, `SSEChatTransport.ts`, and `streamDispatchCoordinator.ts` SHALL be removed.

#### Scenario: No as unknown as in useExecutionOverlay
- **WHEN** `useExecutionOverlay.ts` is checked for `as unknown as`
- **THEN** there SHALL be zero occurrences

#### Scenario: F23 TODO comments removed
- **WHEN** `SSEChatTransport.ts` and `streamDispatchCoordinator.ts` are checked for `TODO(F23)`
- **THEN** there SHALL be zero occurrences

### Requirement: Compat guard functions for legacy type discriminators

For every part whose `type` discriminator string changes (`error` → `data-error`, `citation` → `data-citation`, `subagent` → `data-subagent`, `knowledge-ref` → `data-knowledge-ref`, `tool-call` → `data-tool-call`, `tool-result` → `data-tool-result`), a type guard function SHALL be provided that matches both the legacy and new discriminator strings.

#### Scenario: Legacy error part is recognized
- **WHEN** `isErrorPart(part)` is called with a part having `type === 'error'` (legacy persisted format)
- **THEN** it SHALL return `true`

#### Scenario: New error part is recognized
- **WHEN** `isErrorPart(part)` is called with a part having `type === 'data-error'` (new format)
- **THEN** it SHALL return `true`

#### Scenario: Non-error part is rejected
- **WHEN** `isErrorPart(part)` is called with a part having a different type (e.g., `text`)
- **THEN** it SHALL return `false`

### Requirement: Part timestamp migration

The `timestamp` field on parts SHALL be accessible via a unified accessor `getPartTimestamp(part)` that reads from the custom part `data` payload for data parts and falls back to the legacy top-level field.

#### Scenario: getPartTimestamp reads new data payload
- **WHEN** `getPartTimestamp(part)` is called with a data part whose `data.timestamp` is `123`
- **THEN** it SHALL return `123`

#### Scenario: getPartTimestamp reads legacy field
- **WHEN** `getPartTimestamp(part)` is called with a legacy part whose top-level `timestamp` is `456`
- **THEN** it SHALL return `456`

### Requirement: No runtime behavior change

The type refactoring SHALL NOT change any runtime behavior. All existing consumer code (`Messages.tsx`, `V2ChatContent/index.tsx`, `XBubble`, `MessageGroup`, `SiblingNavigator`, `Flow`, `ContextUsageSummary`, etc.) SHALL continue to work with the same runtime values.

#### Scenario: Compilation passes
- **WHEN** `pnpm run typecheck` is executed
- **THEN** it SHALL exit with code 0

#### Scenario: Existing tests pass
- **WHEN** `pnpm exec jest src/main/utils/aiRuntime/core/tools/__tests__/` is executed
- **THEN** all 75 tests SHALL pass