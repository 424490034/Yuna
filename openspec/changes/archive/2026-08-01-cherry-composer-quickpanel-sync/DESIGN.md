---
archived-with: 2026-08-01-cherry-composer-quickpanel-sync
pulse_change: cherry-composer-quickpanel-sync
role: technical-design
canonical_spec: openspec
---

# Cherry Studio QuickPanel 杩佺Щ 鈥?鎶€鏈璁?
## 1. 鏋舵瀯姒傝

鏈彉鏇村皢 Cherry Studio 鐨?`/` `@` `#` 鍔熻兘浣撶郴瀹屾暣杩佺Щ鑷?yuan-platform锛屽寘鍚笁涓牳蹇冨眰锛?
```
鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?Layer 1: QuickPanel 缁勪欢浣撶郴                                  鈹?鈹?  QuickPanel.tsx (娴眰) + search (鎷奸煶) + section (鍒嗙粍)      鈹?鈹?  + keyboard (閿洏瀵艰埅) + filter/sort (杩囨护鎺掑簭)              鈹?鈹溾攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?Layer 2: Tool Launcher 娉ㄥ唽绯荤粺                               鈹?鈹?  defineTool() 鈫?ComposerToolLauncher 鈫?ToolRuntime           鈹?鈹?  sources: ['popover', 'root-panel'] 鈫?鍙屾簮鍒嗗彂               鈹?鈹溾攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?Layer 3: Suggestion + Token + Data Flow                       鈹?鈹?  / 鈫?UnifiedQuickPanel   @ 鈫?EntityReference   # 鈫?Knowledge 鈹?鈹?  ComposerTokenNode 鈫?V2ChatContent 鈫?Backend 鈫?Agent         鈹?鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?```

## 2. 妯″潡璇︾粏璁捐

### 2.1 QuickPanel 缁勪欢浣撶郴

**杩佺Щ婧?*锛歚d:\code\cherry-studio\src\renderer\components\QuickPanel\`

**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/quickPanel/`

**杩佺Щ鍐呭**锛?- `QuickPanel.tsx` 鈥?娴眰闈㈡澘瀹瑰櫒锛坥pen/close銆乸osition銆乵ax-height锛?- `QuickPanelInput.tsx` 鈥?鎼滅储杈撳叆妗嗭紙鎷奸煶鎼滅储鏀寔锛?- `QuickPanelList.tsx` 鈥?鍒楄〃娓叉煋锛坰ection 鍒嗙粍銆佽櫄鎷熸粴鍔級
- `QuickPanelItem.tsx` 鈥?鍒楄〃椤癸紙icon + label + description + action锛?- `searchAliases.ts` 鈥?鎼滅储鍒悕锛堟嫾闊宠浆鎹級
- `symbols.ts` 鈥?闈㈡澘绗﹀彿甯搁噺锛坄/` `#` `@`锛?- `types.ts` 鈥?绫诲瀷瀹氫箟

**鍏抽敭鎺ュ彛**锛?```typescript
interface QuickPanelOpenOptions {
  title?: string
  list: QuickPanelListItem[]
  symbol: string
  filterFn?: QuickPanelFilterFn
  sortFn?: QuickPanelSortFn
  parentPanel?: QuickPanelOpenOptions
  queryAnchor?: number
  triggerInfo?: QuickPanelTriggerInfo
  trackInputQuery?: boolean
  initialSearchText?: string
}

interface QuickPanelListItem {
  id: string
  label: string
  description?: string
  icon?: ReactNode
  suffix?: ReactNode
  searchAliases?: string[]
  filterText?: string
  disabled?: boolean
  isMenu?: boolean
  action?: (context: QuickPanelActionContext) => void
}
```

### 2.2 Tool Launcher 娉ㄥ唽绯荤粺

**杩佺Щ婧?*锛歚d:\code\cherry-studio\src\renderer\components\composer\tools\`

**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/toolLauncher/`

**鏍稿績绫诲瀷**锛?```typescript
interface ComposerToolLauncher {
  id: string
  kind: 'command' | 'dialog' | 'panel' | 'group'
  label: string
  description?: string
  icon?: ReactNode
  sources?: ('popover' | 'root-panel')[]
  rootPanelPlacement?: 'leading' | 'trailing'
  order?: number
  disabled?: boolean
  disabledReason?: string
  hidden?: boolean
  active?: boolean
  submenu?: ComposerToolLauncher[]
  searchAliases?: string[]
  filterText?: string
  action?: (context: ToolLauncherActionContext) => void
  rootSearchItems?: QuickPanelListItem[]
}

function defineTool(config: ToolDefinition): void
```

**娉ㄥ唽娴佺▼**锛?1. 宸ュ叿瀹氫箟 `defineTool({ key, label, composer: { menuItems } })`
2. 杩愯鏃?`ToolRuntime` 鏀堕泦鎵€鏈?`ComposerToolLauncher`
3. `/` 闈㈡澘 `createUnifiedQuickPanelOpenOptions()` 鎸?section 鑱氬悎
4. 鐢ㄦ埛閫夋嫨 鈫?`onToolLauncherSelect` 鍒嗗彂鍒板搴?action

### 2.3 Suggestion 鎵╁睍閲嶆瀯

**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/suggestionExtension.ts`

**涓変釜婧?*锛?```typescript
// / 鈫?UnifiedQuickPanel锛堣仛鍚堟墍鏈?root-panel launchers锛?{
  pluginKey: 'composer-slash-suggestion',
  char: '/',
  items: async (query) => createUnifiedQuickPanelItems(query, launchers),
  command: handleSlashCommand,  // 鎸?kind 鍒嗘祦
}

// @ 鈫?EntityReference锛堝巻鍙插璇濆紩鐢級
{
  pluginKey: 'composer-at-suggestion',
  char: '@',
  items: async (query) => getEntityReferenceItems(query),
  command: handleEntityReference,  // 鎻掑叆 reference token
}

// # 鈫?KnowledgeBasePanel锛堢煡璇嗗簱閫夋嫨锛?{
  pluginKey: 'composer-hash-suggestion',
  char: '#',
  items: async (query) => getKnowledgeBaseItems(query),
  command: handleKnowledgeBase,  // 鎻掑叆 knowledge token
}
```

**`/` 鍛戒护鍒嗘祦**锛堜慨澶?action 鍛戒护琛屼负锛夛細
```typescript
function handleSlashCommand(editor, range, props) {
  if (props.kind === 'action') {
    // Action 鍛戒护锛氱洿鎺ユ墽琛岋紝涓嶆彃鍏?token
    // 渚嬪锛氫笂浼犳枃浠躲€佸垏鎹㈡ā鍨嬨€佽仈缃戞悳绱€佹繁搴︽€濊€?    props.action?.({ editor, ... })
    return
  }
  // 鏂囨湰鍛戒护锛氭彃鍏?token 鎴栨ā鏉挎枃鏈?  editor.chain().focus().deleteRange(range)
    .insertContent([...]).run()
}
```

### 2.4 瀹炰綋寮曠敤锛坄@` 闈㈡澘锛?
**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/entityReference/`

**鏁版嵁娴?*锛?```
鐢ㄦ埛杈撳叆 @ 鈫?鏌ヨ鍘嗗彶瀵硅瘽鍒楄〃 鈫?閫夋嫨瀵硅瘽 鈫?  鎻掑叆 reference token锛坧ending 鐘舵€侊級 鈫?  寮傛鍔犺浇 transcript 鈫?濉厖 promptText 鈫?  鍙戦€佹椂 token.promptText 鎷煎叆娑堟伅
```

**鏍稿績閫昏緫**锛堝弬鑰?Cherry Studio `useEntityReferenceMentionSource.tsx`锛夛細
```typescript
// 1. 鏌ヨ鍘嗗彶瀵硅瘽
async function fetchReferenceHits(query: string): Promise<EntityReferenceHit[]> {
  if (!query) {
    // 绌烘煡璇細杩斿洖鏈€杩戝璇濆垪琛?    return getRecentConversations(limit: 50)
  }
  // 鎼滅储锛氭寜鍚嶇О鎼滅储
  return searchConversations(query, limit: 50)
}

// 2. 閫夋嫨瀵硅瘽鍚庢彃鍏?token
command: ({ editor }) => {
  editor.chain().focus()
    .insertComposerToken({
      id: `reference:${hit.id}`,
      kind: 'reference',
      label: hit.title,
      promptText: '',  // 寮傛濉厖
      payload: { id: hit.id, name: hit.title }
    })
    .insertContent(' ')
    .run()

  // 3. 寮傛鍔犺浇 transcript
  void fetchTranscript(hit.id).then(promptText => {
    settlePendingReferenceToken(editor, tokenId, promptText)
  })
}
```

**鍚庣 API 闇€姹?*锛?- `GET /ai/conversations/recent?limit=50` 鈥?鏈€杩戝璇濆垪琛?- `GET /ai/conversations/search?q=xxx` 鈥?鎼滅储瀵硅瘽
- `GET /ai/conversations/:id/transcript` 鈥?鍔犺浇瀵硅瘽鍐呭

### 2.5 鐭ヨ瘑搴撻潰鏉匡紙`#` 闈㈡澘锛?
**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/composer/knowledgePanel/`

**鏁版嵁娴?*锛?```
鐢ㄦ埛杈撳叆 # 鈫?鏌ヨ鐭ヨ瘑搴撳垪琛?鈫?閫夋嫨鐭ヨ瘑搴?鈫?  鎻掑叆 knowledge token 鈫?  鍙戦€佹椂 token.knowledgeBaseId 鈫?capabilities.knowledgeBaseIds 鈫?  chat.ts 鈫?aiRuntime agent
```

**鍚庣淇鐐?*锛?1. `chat.ts` handler锛歚AppChatRequest` 鎺ュ彛娣诲姞 `knowledgeBaseIds` 瀛楁
2. `buildAppChatParams`锛氭彁鍙?`knowledgeBaseIds` 浼犲叆 `TerminalChatParams`
3. `aiRuntime` agent锛氭秷璐?`knowledgeBaseIds` 瀛楁

### 2.6 妯″瀷鎻愬強宸ュ叿鏍?
**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/Messages/Inputbar/components/ModelSelector.tsx`

**璁捐**锛?```typescript
// 宸ュ叿鏍忕嫭绔嬬姸鎬?const [mentionedModels, setMentionedModels] = useState<Model[]>([])

// 鍙戦€佹椂浣滀负鐙珛鍙傛暟
onSend(payload, {
  mentionedModels: mentionedModels.map(m => m.id),
  knowledgeBaseIds,
  webSearch,
  thinking,
})
```

### 2.7 V2ChatContent 鏁版嵁娴佷慨澶?
**鐩爣浣嶇疆**锛歚src/renderer/src/components/ai/shared/V2ChatContent/index.tsx`

**淇鍐呭**锛?```typescript
function handleSendMessage(payload: SendMessagePayload) {
  const { text, files, webSearch, thinking, tokens } = payload

  // 浠?tokens 涓彁鍙?capabilities
  const knowledgeBaseIds = tokens
    .filter(t => t.kind === 'knowledge')
    .map(t => t.payload?.knowledgeBaseId)

  const referenceTokens = tokens
    .filter(t => t.kind === 'reference')
    .map(t => ({ id: t.payload?.id, promptText: t.promptText }))

  // 鎷煎叆娑堟伅
  chat.sendMessage({
    text,
    files,
    capabilities: {
      webSearch,
      thinking,
      knowledgeBaseIds,
      references: referenceTokens,
    },
    mentionedModels,  // 浠庡伐鍏锋爮鐘舵€佷紶鍏?  })
}
```

### 2.8 鍚庣淇

**chat.ts handler**锛?```typescript
// AppChatRequest 鎺ュ彛娣诲姞瀛楁
interface AppChatRequest {
  // ...existing fields
  knowledgeBaseIds?: string[]
  references?: { id: string; promptText: string }[]
}

// buildAppChatParams 閫忎紶
function buildAppChatParams(req: AppChatRequest): TerminalChatParams {
  return {
    // ...existing fields
    knowledgeBaseIds: req.knowledgeBaseIds,
    references: req.references,
  }
}
```

**aiRuntime agent**锛?```typescript
// TerminalChatParams 娑堣垂
interface TerminalChatParams {
  // ...existing fields
  knowledgeBaseIds?: string[]
  references?: { id: string; promptText: string }[]
}
```

## 3. 鏂囦欢鍙樻洿娓呭崟

### 鏂板鏂囦欢
| 鏂囦欢 | 璇存槑 |
|------|------|
| `composer/quickPanel/QuickPanel.tsx` | 娴眰闈㈡澘瀹瑰櫒 |
| `composer/quickPanel/QuickPanelInput.tsx` | 鎼滅储杈撳叆 |
| `composer/quickPanel/QuickPanelList.tsx` | 鍒楄〃闈㈡澘 |
| `composer/quickPanel/QuickPanelItem.tsx` | 鍒楄〃椤?|
| `composer/quickPanel/searchAliases.ts` | 鎷奸煶鎼滅储 |
| `composer/quickPanel/symbols.ts` | 闈㈡澘绗﹀彿 |
| `composer/quickPanel/types.ts` | 绫诲瀷瀹氫箟 |
| `composer/quickPanel/unifiedPanel.ts` | 缁熶竴闈㈡澘鑱氬悎 |
| `composer/toolLauncher/types.ts` | Tool Launcher 绫诲瀷 |
| `composer/toolLauncher/defineTool.ts` | 宸ュ叿娉ㄥ唽 |
| `composer/toolLauncher/ToolRuntime.tsx` | 杩愯鏃剁鐞?|
| `composer/entityReference/useEntityReferenceSource.ts` | @ 闈㈡澘婧?|
| `composer/entityReference/fetchTranscript.ts` | 瀵硅瘽鍐呭鍔犺浇 |
| `composer/knowledgePanel/useKnowledgeBaseSource.ts` | # 闈㈡澘婧?|
| `composer/commandPanel/commandItems.tsx` | 鍛戒护瀹氫箟 |
| `Inputbar/components/ModelSelector.tsx` | 妯″瀷閫夋嫨鍣?|

### 淇敼鏂囦欢
| 鏂囦欢 | 鍙樻洿 |
|------|------|
| `composer/suggestionExtension.ts` | 閲嶆瀯涓轰笁涓簮 + 鍛戒护鍒嗘祦 |
| `composer/ComposerTokenNode.ts` | 鎵╁睍 reference/knowledge token 娓叉煋 |
| `composer/preset.ts` | 娉ㄥ叆 Tool Launcher 娉ㄥ唽 |
| `V2ChatContent/index.tsx` | tokens 鈫?capabilities 杞崲 |
| `server/app/ai/chat.ts` | 鎺ユ敹 knowledgeBaseIds |
| `aiRuntime/agents/...` | 娑堣垂 knowledgeBaseIds |

### 鍒犻櫎/鏇挎崲鏂囦欢
| 鏂囦欢 | 鍘熷洜 |
|------|------|
| `composer/quickPanel/commandItems.tsx` | 鏇挎崲涓?Tool Launcher 娉ㄥ唽 |
| `composer/quickPanel/modelItems.tsx` | 妯″瀷鎻愬強绉诲埌宸ュ叿鏍?|
| `composer/quickPanel/knowledgeItems.tsx` | 鏇挎崲涓虹煡璇嗗簱闈㈡澘 |

## 4. 娴嬭瘯绛栫暐

### 鍗曞厓娴嬭瘯
- QuickPanel 缁勪欢娓叉煋銆佹悳绱€佽繃婊ゃ€佹帓搴?- Tool Launcher 娉ㄥ唽銆佸弻婧愬垎鍙?- Token 搴忓垪鍖?鍙嶅簭鍒楀寲
- 鏁版嵁娴佽浆鎹㈤€昏緫

### 闆嗘垚娴嬭瘯
- `/` 闈㈡澘鎵撳紑/閫夋嫨/鍏抽棴
- `@` 闈㈡澘鏌ヨ/閫夋嫨/transcript 鍔犺浇
- `#` 闈㈡澘閫夋嫨/鏁版嵁娴?- 绔埌绔彂閫佹秷鎭惈 knowledgeBaseIds

### 鍥炲綊娴嬭瘯
- 鐜版湁杈撳叆鏍忓姛鑳戒笉鍙楀奖鍝?- 鐜版湁娑堟伅鍙戦€佹祦绋嬫甯?- 妯″瀷鍒囨崲鍔熻兘姝ｅ父

## 5. 椋庨櫓涓庣紦瑙?
| 椋庨櫓 | 缂撹В |
|------|------|
| 鍘嗗彶瀵硅瘽 API 涓嶅瓨鍦?| 鍏堝疄鐜?API 鎺ュ彛锛屽啀鎺ュ叆瀹炰綋寮曠敤 |
| QuickPanel 缁勪欢涓?antd 涓婚鍐茬獊 | 浣跨敤 styled-components 灏佽锛屼笉渚濊禆 antd |
| Tool Launcher 娉ㄥ唽绯荤粺澶嶆潅搴?| 鍒嗛樁娈靛疄鐜帮細鍏?`/` 闈㈡澘锛屽啀鎵╁睍 `@` `#` |
| 妯″瀷鎻愬強鎿嶄綔璺緞鍙樻洿 | 淇濈暀 `@` 闈㈡澘鐨勬ā鍨嬫彁鍙婁綔涓鸿繃娓℃湡鏂规 |