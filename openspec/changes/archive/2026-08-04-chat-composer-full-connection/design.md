---
archived-with: 2026-08-04-chat-composer-full-connection
status: final
---
## Context

V2ChatContent 褰撳墠浣跨敤 ChatComposerAdapter锛?20 琛屾渶灏忓３锛変綔涓鸿緭鍏ユ爮锛屼粎浼犻€?5 涓?props锛坄onSubmit/onStop/isGenerating/disabled/placeholder`锛夛紝鍙戦€?payload 鍙惈 `{ text, tokens }`銆傚畬鏁寸増 ChatComposer.tsx锛?045 琛岋級宸蹭粠 cherry-studio 鍚屾锛屼絾渚濊禆 30 涓湰鍦?stub 瀹炵幇涓旀湭鍦ㄤ换浣曢〉闈㈠紩鐢ㄣ€?
yuan-platform 鍚庣宸叉湁瀹屾暣鐨勬暟鎹眰鏀寔锛歶seAiChat锛圫SE 娴佸紡瀵硅瘽锛夈€乽seChatStore锛圸ustand 浼氳瘽绠＄悊锛夈€乽seFeatureAgentConfig锛堝姪鎵嬮厤缃級銆乽seModelsCatalog锛堟ā鍨嬪垪琛級銆乽seAIKnowledgeList锛堢煡璇嗗簱鍒楄〃锛夈€乽seProviderList锛圥rovider 鍒楄〃锛夈€乽seElectronStoreValue锛堟寔涔呭寲瀛樺偍锛夌瓑銆備粎缂哄皯閫傞厤灞傚皢杩欎簺 hooks 杩炴帴鍒?ChatComposer銆?
## Goals / Non-Goals

**Goals:**
- 灏?V2ChatContent 鐨勮緭鍏ユ爮浠?ChatComposerAdapter 鍗囩骇涓哄畬鏁?ChatHomeComposer
- 浣块檮浠朵笂浼犮€佽仈缃戞悳绱€佸唴缃?MCP 鐘舵€併€佺煡璇嗗簱閫夋嫨銆佹€濊€冩ā寮忋€?@# 蹇嵎闈㈡澘銆佸簳閮ㄥ伐鍏锋爮銆佹秷鎭紪杈戙€佽窡杩涢槦鍒椼€佷笂涓嬫枃娓呴櫎绛夊姛鑳藉叏閮ㄥ彲鐢?- 淇濇寔 ChatComposer.tsx 鏍稿績閫昏緫闆朵慨鏀癸紙閫傞厤灞傛ā寮忥級
- 鍏ㄩ儴浣跨敤鐜版湁 hooks/API锛屼笉寮曞叆鏂颁緷璧?
**Non-Goals:**
- 涓嶆敼鍔?AgentChatContent 鐨勬棫 Inputbar 缁勪欢
- 涓嶆敼鍔?`composer/toolRuntime/` 鍜?`composer/variants/shared/` 宸叉湁妯″潡
- 涓嶆敼鍔?`useAiChat` 鏍稿績閫昏緫
- 涓嶆敼鍔?`useChatStore` 鏍稿績閫昏緫
- 涓嶅紩鍏ユ柊鐨勫悗绔?API 鎴栨暟鎹簱 schema

## Decisions

### Decision 1: 閫傞厤灞傛ā寮?vs 鐩存帴淇敼 ChatComposer.tsx

**閫夋嫨**锛氶€傞厤灞傛ā寮忋€?
**鏂规**锛氬湪 `composer/adapter/` 涓嬫柊寤洪€傞厤妯″潡锛屽皢 yuan-platform 鐪熷疄 hooks 鍖呰涓?ChatComposer 鏈熸湜鐨勬帴鍙ｃ€侰hatComposer.tsx 浠呬慨鏀?import 閮ㄥ垎锛屾牳蹇冮€昏緫闆朵慨鏀广€?
**鐞嗙敱**锛?- ChatComposer.tsx 浠?cherry-studio 鍚屾鑰屾潵锛岄€傞厤灞傞殧绂诲悗鍚庣画澧為噺鍚屾鍙渶閲嶆柊鍚屾 ChatComposer.tsx
- 閫傞厤灞傚彲鐙珛娴嬭瘯锛岀被鍨嬭浆鎹㈤泦涓鐞?- 閫傞厤灞傚彲琚涓?Composer 鍙樹綋閲嶇敤

**鏇夸唬鏂规**锛氱洿鎺ヤ慨鏀?ChatComposer.tsx 鏇挎崲 stub 瀹炵幇銆傝鎷掔粷鍥犱负浼氬鑷村悗缁?Cherry Studio 鍚屾鏃舵瘡娆￠兘闇€瑕佹墜鍔ㄥ悎骞躲€?
### Decision 2: Context 鑼冨洿

**閫夋嫨**锛氭柊寤?ChatWriteContext 鍜?MessageEditingContext 涓や釜鐙珛 Provider銆?
**鏂规**锛欳hatWriteContext 鎻愪緵 `pause/startNewContext/editMessage/forkAndResend` 鎺ュ彛锛岀粦瀹氬埌 useChatStore/useAiChat銆侻essageEditingContext 绠＄悊缂栬緫鎬侊紝鏀寔 Messages 鍖哄煙缂栬緫鎸夐挳瑙﹀彂杈撳叆鏍忕紪杈戙€?
**鐞嗙敱**锛?- ChatWriteContext 鐨勭敓鍛藉懆鏈熶笌鑱婂ぉ浼氳瘽缁戝畾锛屼笉灞炰簬鍗曚竴缁勪欢鍐呴儴鐘舵€?- MessageEditingContext 鐘舵€侀渶瑕佸湪澶氫釜缁勪欢闂村叡浜紙ChatComposerInner + Messages 鍖哄煙锛?- 涓?cherry-studio 鏋舵瀯瀵归綈

**鏇夸唬鏂规**锛氬皢鎵€鏈夌姸鎬佸唴鑱斿埌 V2ChatContent銆傝鎷掔粷鍥犱负浼氬鑷寸粍浠惰繃浜庤噧鑲匡紝涓旂紪杈戞€佹棤娉曞湪 Messages 鍖哄煙鍏变韩銆?
### Decision 3: V2ChatContent 浣跨敤 ChatHomeComposer

**閫夋嫨**锛氫娇鐢?`ChatHomeComposer` 鍙樹綋銆?
**鏂规**锛歏2ChatContent 鐨?`ConversationComposerSlot.fallback` 浠?ChatComposerAdapter 鏇挎崲涓?ChatHomeComposer + ChatWriteProvider銆?
**鐞嗙敱**锛?- V2ChatContent 鍦?feature 妯″潡涓睘浜?棣栭〉"鍦烘櫙
- ChatHomeComposer 鍐呯疆浜嗗簳閮ㄥ伐鍏锋爮銆佷笂涓嬫枃鎺т欢绛夛紝涓?V2ChatContent 鐜版湁甯冨眬鏇村尮閰?- 鍙€氳繃 `externalContextControls` 鎺у埗鏈潵鍒囨崲鍒板璇濊鎯呴〉妯″紡

**鏇夸唬鏂规**锛氫娇鐢?ChatComposer 鍩虹缁勪欢銆傝鎷掔粷鍥犱负闇€瑕佹墜鍔ㄥ疄鐜版洿澶?UI 鍏冪礌銆?
### Decision 4: 绫诲瀷杞崲浣嶇疆

**閫夋嫨**锛氭墍鏈夌被鍨嬭浆鎹㈠湪閫傞厤灞傞泦涓鐞嗐€?
**鏂规**锛氬湪 `adapter/types.ts` 涓畾涔夎浆鎹㈠嚱鏁帮紙`toModel/toProvider/toKnowledgeBase`锛夛紝閫傞厤灞傚鍑虹殑鏄?ChatComposer 鏈熸湜鐨勭被鍨嬨€?
**鐞嗙敱**锛?- 閫傞厤灞傛槸鍞竴鐭ユ檽涓や釜绯荤粺绫诲瀷宸紓鐨勫湴鏂?- 绫诲瀷杞崲锛坄number鈫攕tring`銆佹帴鍙ｅ舰鐘跺樊寮傦級闆嗕腑澶勭悊锛屼究浜庡璁″拰娴嬭瘯
- ChatComposer.tsx 浣跨敤 adapter 瀵煎嚭鐨勭被鍨嬶紝鏃犻渶鍏冲績鍘熷绫诲瀷

### Decision 5: 妯″瀷宸ュ叿鍑芥暟涓嶅紩鍏?cherry-studio 渚濊禆

**閫夋嫨**锛氱洿鎺ュ疄鐜颁负 yuan-platform 鐗堟湰銆?
**鏂规**锛歚modelUtils.ts` 涓殑鍑芥暟锛坄canModelUseAssistantWebSearch`銆乣isGPT5SeriesReasoningModel` 绛夛級鍩轰簬妯″瀷鍚嶇О/Provider 鍋氬瓧绗︿覆鍖归厤鎴栫畝鍗曢€昏緫鍒ゆ柇銆?
**鐞嗙敱**锛?- 涓嶄緷璧栧鏉傜殑 AI SDK 绫诲瀷
- 閬垮厤寮曞叆涓嶅繀瑕佺殑璺ㄩ」鐩緷璧?- 鍔熻兘鍚庣画鍙牴鎹渶瑕侀€愭涓板瘜

## Risks / Trade-offs

| 椋庨櫓绛夌骇 | 椋庨櫓鎻忚堪 | 缂撹В鎺柦 |
|---------|---------|---------|
| CRITICAL | `useAssistant` 閫傞厤灞傞渶瑕?AgentConfig 鏈?name/modelId/enableWebSearch/reasoning_effort/knowledgeBaseIds 瀛楁锛屼絾褰撳墠 useFeatureAgentConfig 鍙繑鍥?permissionMode/claudePermissionMode | 鎵╁睍 useFeatureAgentConfig 杩斿洖鏇村瀛楁锛屾垨鏂板缓 useAgentDetail hook 閫氳繃 NodeIPCServerUrl 鑾峰彇瀹屾暣閰嶇疆 |
| HIGH | ChatWriteContext 鐨?editMessage/forkAndResend 闇€瑕?useChatStore 鏀寔娑堟伅缂栬緫锛屼絾褰撳墠鏃犵洿鎺?API | 閫氳繃 useAiChat 鐨?replaceMessages 瀹炵幇娑堟伅鏇挎崲锛屾垨鎵╁睍 useChatStore.sendMessage 鏀寔缂栬緫妯″紡 |
| HIGH | useTopicMutations 鐨?updateTopic 闇€瑕佷慨鏀?topic 鐨?assistantId锛屼絾 useChatStore 鏃犵洿鎺?API | 浣跨敤 switchSession 鍒囨崲浼氳瘽锛屾垨閫氳繃 newSession 鍒涘缓鏂颁細璇?|
| MEDIUM | usePreference/useCache 浣跨敤 useElectronStoreValue锛宬ey 鏄?StorageKey 鏋氫妇锛屼絾 ChatComposer 浣跨敤瀛楃涓?key | 鐩存帴浣跨敤 useElectronStoreContext 鐨?getStore/setStore 缁曡繃鏋氫妇 |
| MEDIUM | useCommandHandler 闇€瑕佸懡浠ゅ悕鍒板揩鎹烽敭鐨勬槧灏勶紝浣?yuan-platform 鏃犵粺涓€鍛戒护娉ㄥ唽绯荤粺 | 鍦ㄩ€傞厤灞備腑缁存姢 CommandShortcutMap锛屾垨浣跨敤 window.addEventListener 鐩存帴鐩戝惉 |
| LOW | 鍏朵綑椋庨櫓锛坱oast 妯″潡绾ц皟鐢ㄣ€乸endingApprovals 闈?React 鐘舵€併€乲nowledgeBases 鍒嗛〉锛?| 鍦ㄥ搴旈€傞厤妯″潡涓疄鐜扮畝鍖栫増鏈?
## Business Logic Integration Check

### 妫€鏌ヨ寖鍥?
鏈彉鏇存秹鍙婂灞備笟鍔￠€昏緫瀵规帴锛岄渶瑕佸湪瀹炵幇瀹屾垚鍚庨€愬眰楠岃瘉鎺ュ彛濂戠害鐨勬纭€э細

```
鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?鈹?                  V2ChatContent                      鈹?鈹? 鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹? 鈹?          ChatHomeComposer (onSend)            鈹? 鈹?鈹? 鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹?                鈹?鍥炶皟绛惧悕鍖归厤                       鈹?鈹? 鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈻尖攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹? 鈹?        handleSendMessage (鏂扮鍚?              鈹? 鈹?鈹? 鈹? text: string, options?: {                    鈹? 鈹?鈹? 鈹?   mentionedModels?, userMessageParts?,       鈹? 鈹?鈹? 鈹?   reasoningEffort?, fastMode?                鈹? 鈹?鈹? 鈹? }                                            鈹? 鈹?鈹? 鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹?                鈹?payload 瀹屾暣鎬?                    鈹?鈹? 鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈻尖攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹? 鈹?        useChatStore.sendMessage               鈹? 鈹?鈹? 鈹? { text, attachments, webSearch,              鈹? 鈹?鈹? 鈹?   knowledgeBaseIds, reasoningEffort, ... }    鈹? 鈹?鈹? 鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹?                                                    鈹?鈹? 鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹? 鈹?        ChatWriteContext                       鈹? 鈹?鈹? 鈹? pause 鈫?abortRun()                           鈹? 鈹?鈹? 鈹? startNewContext 鈫?newSession()               鈹? 鈹?鈹? 鈹? editMessage 鈫?replaceMessages()              鈹? 鈹?鈹? 鈹? forkAndResend 鈫?sendMessage()                鈹? 鈹?鈹? 鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹?                                                    鈹?鈹? 鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹? 鈹?     MessageEditingContext                     鈹? 鈹?鈹? 鈹? Messages 鍖哄煙 鈫?startEditing()               鈹? 鈹?鈹? 鈹? ChatComposer 鈫?editingMessage (娑堣垂)          鈹? 鈹?鈹? 鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹? 鈹?鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?```

### 妫€鏌ユ竻鍗?
#### 1. Adapter 灞傛帴鍙ｅ绾︽鏌?- 姣忎釜 adapter hook 鐨勮繑鍥炲€肩被鍨嬪繀椤讳笌 ChatComposer 鏈熸湜鐨勬帴鍙ｅ畬鍏ㄤ竴鑷?- 鐗瑰埆鍏虫敞 `useAssistant` 鐨?`AssistantContext` 褰㈢姸锛坅ssistant銆乵odel銆乻etModel銆乽pdateAssistantSettings 绛夊瓧娈碉級
- 鍏虫敞 `useTopicStreamStatus` 鐨?`{ isPending, isFulfilled, markSeen }` 鐢熷懡鍛ㄦ湡

#### 2. 绫诲瀷杞崲姝ｇ‘鎬ф鏌?- `toKnowledgeBase`锛歚number 鈫?string` 杞崲蹇呴』鍦ㄦ墍鏈変娇鐢ㄨ矾寰勪笂姝ｇ‘
- `toModel`锛歚supportsVision` 绛夊彲閫夊瓧娈电殑榛樿鍊煎鐞?- 绌哄€?undefined 杈圭晫锛歚data?.result ?? []` 绛夐槻寰℃€у鐞?
#### 3. ChatWriteContext 缁戝畾妫€鏌?- `pause` 鏄惁纭疄璋冪敤 `useChatStore.abortRun()` 骞跺仠姝㈡祦寮忚緭鍑?- `startNewContext` 鏄惁鍒涘缓鏂颁細璇濆苟閲嶇疆杈撳叆鏍?- `editMessage` 鍜?`forkAndResend` 鐨?messages 鎿嶄綔鏄惁涓?V2ChatContent 鐨勬秷鎭鐞嗕竴鑷?
#### 4. MessageEditingContext 閫氫俊妫€鏌?- Messages 鍖哄煙缂栬緫鎸夐挳 -> `startEditing()` 璋冪敤閾炬槸鍚﹀畬鏁?- 缂栬緫鎬佸彇娑堝悗 ChatComposer 鏄惁鎭㈠鍒版甯歌緭鍏ユā寮?- `editingSessionId` 鑷鏄惁闃叉缂栬緫鎬佸啿绐?
#### 5. V2ChatContent 鍥炶皟绛惧悕鍖归厤妫€鏌?- `handleSendMessage` 鏂扮鍚嶆槸鍚︿笌 `ChatHomeComposer.onSend` 绫诲瀷鍏煎
- `options.userMessageParts` 涓殑 parts 鏄惁鑳芥纭浆鎹负 `SendMessagePayload` 鐨?fields
- 鏂板鍥炶皟 `handleNewTopic`銆乣handleCreateEmptyTopic`銆乣handleDraftAssistantChange` 鏄惁琚纭Е鍙?
#### 6. 鍙戦€?payload 瀹屾暣鎬ф鏌?- 闄勪欢涓婁紶 鈫?`attachments` 瀛楁姝ｇ‘浼犻€?- 鑱旂綉鎼滅储 鈫?`webSearch` 鏍囪姝ｇ‘浼犻€?- 鐭ヨ瘑搴撻€夋嫨 鈫?`knowledgeBaseIds` 姝ｇ‘浼犻€?- 鎬濊€冩ā寮?鈫?`reasoningEffort` 姝ｇ‘浼犻€?- 澶氬弬鏁扮粍鍚堝彂閫佹椂鎵€鏈夊瓧娈典笉涓㈠け

#### 7. 鍥炲綊妫€鏌?- AgentChatContent 鐨勬棫 Inputbar 鏈彈褰卞搷
- V2ChatContent 鐨勬秷鎭垪琛ㄣ€佷細璇濈鐞嗐€佹祦寮忔覆鏌撲笉鍙楀奖鍝?- 鏃?ChatComposerAdapter 纭鏃犲紩鐢ㄥ悗鍒犻櫎