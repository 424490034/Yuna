---
archived-with: 2026-08-05-f23-type-system-unification
pulse_change: f23-type-system-unification
role: technical-design
canonical_spec: openspec
---

## Context

`YuanUIMessage` 鏄嫭绔?interface锛屼笌 `ai` SDK 鐨?`UIMessage<METADATA, DATA_PARTS, TOOLS>` 娉涘瀷鏃犵户鎵垮叧绯伙紝瀵艰嚧 3 涓枃浠朵腑 7 澶?`as unknown as` 鏂█銆傜敤鎴风‘璁ら噰鐢?*鏂规 B锛圕herry 寮?DataUIPart 鍏ㄦ秷闄わ級**锛氬皢 `YuanMessagePart` 鏀舵暃涓?`UIMessagePart<YuanDataPartTypes, YuanTools>`锛屽疄鐜伴浂鏂█銆?
`ai` SDK v6.0.143+ 鐨?`UIMessage` 涓烘硾鍨嬫帴鍙ｏ細
```typescript
interface UIMessage<METADATA = unknown, DATA_PARTS extends UIDataTypes = UIDataTypes, TOOLS extends UITools = UITools>
type UIMessagePart<DATA_TYPES, TOOLS> = TextUIPart | ReasoningUIPart | ToolUIPart<TOOLS> | DynamicToolUIPart | SourceUrlUIPart | SourceDocumentUIPart | FileUIPart | DataUIPart<DATA_TYPES> | StepStartUIPart
type DataUIPart<DATA_TYPES> = { [NAME in keyof DATA_TYPES]: { type: `data-${NAME}`, id?: string, data: DATA_TYPES[NAME] } }
```

## Goals / Non-Goals

**Goals:**
- `YuanUIMessage extends UIMessage<YuanUIMessageMetadata, YuanDataPartTypes, UITools>`锛屼繚鐣?`content`/`createdAt`/`updatedAt` 鎵╁睍瀛楁
- `YuanMessagePart = UIMessagePart<YuanDataPartTypes, YuanTools>` 鈥?闆舵柇瑷€
- 鑷畾涔?part锛坱ool-call/tool-result/error/citation/subagent/agent-task-event/translation/knowledge-ref锛夋敞鍐屼负 `YuanDataPartTypes`
- 鍏煎瀹堝崼鍑芥暟锛坄isErrorPart()` 绛夛級鍚屾椂鍖归厤鏂版棫 type 鍒ゅ埆瀛楃涓诧紙鍏煎 DB 宸插瓨娑堟伅锛?- 鍒犻櫎 7 澶?`as unknown as` 涓?`TODO(F23)` 娉ㄩ噴
- 闆惰繍琛屾椂琛屼负鍙樻洿锛堥櫎鍒ゅ埆瀛楃涓诧級

**Non-Goals:**
- 涓嶅己鍒?Tool 閮ㄥ垎杩涘叆 `ToolUIPart<TOOLS>` state union锛堝舰鐘跺樊寮傝繃澶э級
- 涓嶅紩鍏ユ柊渚濊禆
- 涓嶆敼鍔ㄦ秷鎭骇鎸佷箙鍖栫粨鏋勶紙`YuanUIMessageMetadata` 淇濇寔锛?
## Decisions

### Decision 1: YuanMessagePart = UIMessagePart<YuanDataPartTypes, YuanTools>

**閫夋嫨**锛歚YuanMessagePart` 浠庢湰鍦?11 鎴愬憳鑱斿悎鏀逛负 SDK `UIMessagePart<YuanDataPartTypes, YuanTools>` 绫诲瀷鍒悕銆?
**鐞嗙敱**锛?- 绫诲瀷绯荤粺鑷姩鍖呭惈 SDK 鍐呯疆 part锛坱ext/reasoning/file锛? 鑷畾涔?`DataUIPart<YuanDataPartTypes>`
- `YuanUIMessage.parts` 涓?`UIMessage.parts` 绫诲瀷瀹屽叏涓€鑷?鈫?娑堟伅绾ч浂鏂█

**瀹炵幇**锛?```typescript
export type YuanMessagePart = UIMessagePart<YuanDataPartTypes, YuanTools>;
```

### Decision 2: YuanDataPartTypes 瀹氫箟

**閫夋嫨**锛氬畾涔?`YuanDataPartTypes extends UIDataTypes`锛屾敞鍐?8 涓嚜瀹氫箟 part 鏁版嵁褰㈢姸銆?
```typescript
export interface YuanDataPartTypes extends UIDataTypes {
  'tool-call': ToolCallPartData;       // { toolCallId, toolName, args, approvalState?, approvalId?, approval?, timestamp }
  'tool-result': ToolResultPartData;   // { toolCallId, toolName, result, isError?, timestamp }
  error: ErrorPartData;                // { message, code?, retryable?, timestamp }
  citation: CitationPartData;          // { title, url?, content?, timestamp }
  subagent: SubagentPartData;          // { agentId, agentName, task, status, parts, error?, timestamp }
  'agent-task-event': AgentTaskEventPartData;  // 鐜版湁 DataAgentTaskEventPart['data'] + timestamp
  translation: TranslationPartData;    // { sourceText, translatedText, targetLanguage, sourceLanguage?, timestamp }
  'knowledge-ref': KnowledgeRefPartData; // { references, timestamp }
}
```

**鐞嗙敱**锛歚DataUIPart<'data-${NAME}'>` 鐨?`data` 瀛楁鎵胯浇鑷畾涔夎浇鑽凤紱`timestamp` 杩佸叆 data 淇濈暀鎺掑簭鑳藉姏銆?
### Decision 3: 鍏煎瀹堝崼鍑芥暟锛堝叧閿級

**閫夋嫨**锛氫负姣忎釜 type 鍒ゅ埆瀛楃涓插彉鍖栫殑 part 鎻愪緵鍏煎瀹堝崼锛屽悓鏃跺尮閰嶆柊鏃у瓧绗︿覆銆?
```typescript
// 鏃ф寔涔呭寲娑堟伅: type='error'锛屾柊娑堟伅: type='data-error'
export function isErrorPart(part: YuanMessagePart): part is DataUIPart<YuanDataPartTypes, 'error'> {
  return part.type === 'data-error' || part.type === 'error';
}
```

**鐞嗙敱**锛欴B 宸插瓨娑堟伅鐨?part.type 浠嶆槸鏃у瓧绗︿覆锛岀洿鎺ュ垏鎹細瀵艰嚧娓叉煋澶辨晥銆傚畧鍗嚱鏁版槸杩佺Щ妗ャ€?
### Decision 4: FilePart 鈫?FileUIPart 閫傞厤

**閫夋嫨**锛氳瘎浼板悗鍐冲畾 `FilePart` 鏄犲皠銆傝嫢 `FileUIPart` blob 褰㈢姸锛坄file: {type, data}`锛変笌鐜?`url/mediaType` 宸紓杩囧ぇ锛屽垯浣滀负 `data-file` 鑷畾涔夊潡娉ㄥ唽锛岄伩鍏嶇牬鍧忔覆鏌撱€?
**锛堝緟瀹炵幇闃舵楠岃瘉锛?*锛氭鏌?`FileUIPart` 褰㈢姸涓庢覆鏌撶粍浠跺悗瀹氬ず銆?
### Decision 5: 娑堣垂鑰呰縼绉荤瓥鐣?
**閫夋嫨**锛?- `part.type` 鍒ゅ埆鏇存柊涓哄吋瀹瑰畧鍗垨鏂板瓧绗︿覆
- `part.id` 鈫?`key={index}`锛堝唴缃?part锛夛紱鑷畾涔?part 淇濈暀 `part.id`
- `part.timestamp` 鈫?`part.data.timestamp`锛堣嚜瀹氫箟 part锛?
## Risks / Trade-offs

| 椋庨櫓 | 缂撹В鎺柦 |
|------|---------|
| 鍒ゅ埆瀛楃涓插彉鍖栫牬鍧?DB 鏃ф秷鎭覆鏌?| 鍏煎瀹堝崼鍑芥暟鍚屾椂鍖归厤鏂版棫 type |
| `timestamp` 杩佸叆 data 鐮村潖鎺掑簭閫昏緫 | 鎻愪緵 `getPartTimestamp(part)` 缁熶竴璇诲彇 |
| `part.id` 绉婚櫎褰卞搷 React key | `key={index}` + 绋冲畾鎬ц瘎浼?|
| FilePart blob 閫傞厤澶嶆潅 | 闄嶇骇涓?`data-file` 鑷畾涔夊潡 |
| 40+ 娑堣垂鑰呮枃浠剁被鍨嬮敊璇?| 鍒?wave 杩佺Щ锛屾瘡 wave 璺?typecheck |

## Migration Plan

### Wave 1: 绫诲瀷灞傞噸鏋?1. `types/parts.ts`锛氬畾涔?`YuanDataPartTypes` + 鍚?PartData 褰㈢姸 + 鍏煎瀹堝崼鍑芥暟
2. `types/message.ts`锛歚YuanUIMessage extends UIMessage<...>`
3. `types/transport.ts`锛歚ChatTransport<YuanUIMessage>` + `readUIMessageStream<YuanUIMessage>`

### Wave 2: 鍒涘缓鐐归€傞厤
4. `types/compat.ts`锛歚persistentMessageToYuanUIMessage`/`toYuanUIMessage` 鎸夋柊 part 褰㈢姸鍒涘缓
5. 鍏朵粬 part 鍒涘缓鐐癸紙server 娑堟伅瑙ｆ瀽銆佹祦寮忓鐞嗭級

### Wave 3: 娑堣垂鐐硅縼绉?6. 20 涓枃浠?46 澶?`part.type` 鍒ゅ埆 鈫?鍏煎瀹堝崼/鏂板瓧绗︿覆
7. 37 澶?`part.id` 鈫?key 绛栫暐
8. 10 澶?`part.timestamp` 鈫?缁熶竴璇诲彇鍑芥暟

### Wave 4: 鏂█娑堥櫎
9. `useExecutionOverlay.ts`锛? 澶?`as unknown as` 鈫?0
10. `SSEChatTransport.ts`/`streamDispatchCoordinator.ts`锛氬垹闄?TODO(F23)

### Wave 5: 楠岃瘉
11. `pnpm typecheck` 闆堕敊璇?12. `jest` 鍏ㄩ噺 + 娓叉煋缁勪欢娴嬭瘯
13. `eslint` 淇敼鏂囦欢
