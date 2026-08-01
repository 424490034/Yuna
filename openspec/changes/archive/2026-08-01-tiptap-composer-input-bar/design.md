---
archived-with: 2026-08-01-tiptap-composer-input-bar
status: final
---
# Design: Tiptap Composer Input Bar

## 鏋舵瀯鍐崇瓥

### 1. 缂栬緫鍣ㄥ唴鏍革細杞婚噺 Composer 鎵╁睍闆?
閲囩敤杞婚噺鎵╁睍绛栫暐锛屼粎鍖呭惈鏈€灏忚妭鐐归泦锛?
- `ComposerDocument` (doc, topNode, content: block+)
- `ComposerParagraph` (paragraph, group: block, content: inline*)
- `ComposerText` (text, group: inline)
- `ComposerHardBreak` (hardBreak, inline, linebreakReplacement: true) - Enter 鎻掑叆 `\n` 鑰岄潪鏂版钀斤紝淇濇寔鍗曟钀芥ā鍨?- `ComposerUndoRedo` - 鍩轰簬 `@tiptap/pm/history`锛?00 姝ユ繁搴︼紝500ms 鍒嗙粍寤惰繜
- `Placeholder` - 鑷畾涔夊崰浣嶇鎵╁睍
- `ComposerTokenNode` - 鑷畾涔?inline atom 鑺傜偣
- `ComposerSuggestionExtension` - 鍩轰簬 `@tiptap/suggestion` 鐨勫缓璁潰鏉?
**鍗曟钀芥ā鍨?*锛氱紪杈戝櫒濮嬬粓鍙湁涓€涓钀斤紝鍐呴儴閫氳繃 hardBreak 鎹㈣銆傝繖浣垮緱搴忓垪鍖?鍙嶅簭鍒楀寲鏇寸畝鍗曪紝token 鐨?textOffset 瀹氫綅鏇寸簿纭€?
### 2. ComposerTokenNode锛氬唴鑱?Token 鑺傜偣

- tiptap `Node.create({ name: 'composerToken', inline: true, group: 'inline', atom: true })`
- 閫氳繃 `ReactNodeViewRenderer` 娓叉煋涓?`<span contentEditable={false}>`
- 灞炴€э細`id`銆乣kind`銆乣label`銆乣icon`銆乣description`銆乣promptText`銆乣payload`
- `renderText()` 杩斿洖 `promptText`锛屽簭鍒楀寲鏃惰緭鍑哄疄闄呮枃鏈?- 鏀寔 Backspace/Delete 鍒犻櫎
- Token 绫诲瀷锛歚file`銆乣model`銆乣knowledge`銆乣command`銆乣reference`

### 3. 搴忓垪鍖?鍙嶅簭鍒楀寲

**搴忓垪鍖?* `serializeComposerDocument(editor)`:
- 閬嶅巻 JSONContent 鏍戯紝鏂囨湰 + hardBreak 鎷兼帴涓虹函鏂囨湰瀛楃涓?- 璁板綍姣忎釜 token 鐨?`textOffset`锛堝湪鏂囨湰涓殑浣嶇疆锛夊拰 `index`
- 杈撳嚭 `{ text: string, tokens: ComposerSerializedToken[] }`

**鍙嶅簭鍒楀寲** `createComposerDocumentContent(text, snapshot?)`:
- 浠?`ComposerMessageSnapshot` 鎭㈠缂栬緫鍣ㄥ唴瀹?- 鎸?textOffset 鎺掑簭 tokens锛屽湪鏂囨湰涓彃鍏?token 鑺傜偣
- 浠呮仮澶嶉潪 promptVariable 鐨?token 绫诲瀷

### 4. 妯″瀷閫夋嫨淇濈暀绛栫暐

妯″瀷閫夋嫨鍣ㄤ粠 antdx Sender 鐨?footer 杩佺Щ鍒?tiptap 缂栬緫鍣ㄥ閮ㄥ伐鍏锋爮锛?
- 淇濇寔鐜版湁鐨?`menuItems`锛堥鏋勫缓鑿滃崟椤癸紝甯?provider 鍥炬爣锛夊拰 `models`锛堝姩鎬佹瀯寤猴級鍙屾ā寮?- 淇濇寔 `getModelIconPath` provider 鍥炬爣鑾峰彇閫昏緫
- 淇濇寔鏆楄壊涓婚 `invert(1)` 閫傞厤
- 浣嶇疆锛氱紪杈戝櫒涓嬫柟宸ュ叿鏍忥紝涓庤仈缃戞悳绱€佹帹鐞嗗紑鍏炽€丮CP 寰界珷銆佺煡璇嗗簱閫夋嫨鍣ㄥ悓琛?
### 5. 寤鸿闈㈡澘锛圦uickPanel锛?
鍩轰簬 `@tiptap/suggestion` 瀹炵幇锛?
- `/` 瑙﹀彂鍛戒护闈㈡澘锛堝揩鎹锋搷浣滐級
- `@` 瑙﹀彂妯″瀷鎻愬強锛堟ā鍨嬪垏鎹級
- `#` 瑙﹀彂鐭ヨ瘑搴撻€夋嫨
- 闈㈡澘閫氳繃 `Suggestion` 鎻掍欢 + `PluginKey` 绠＄悊
- 娴姩闈㈡澘浣跨敤 antd `Popover` 鎴栬嚜瀹氫箟娴姩灞?
### 6. 绮樿创澶勭悊

- 鐭枃鏈?-> 璧伴粯璁?tiptap 绮樿创琛屼负
- 闀挎枃鏈紙> 闃堝€硷級-> 鍒涘缓涓存椂鏂囦欢锛屾坊鍔犱负 file token
- 鍥剧墖鏂囦欢 -> 閫氳繃 nodeServer 淇濆瓨鍒板瓨鍌ㄧ洰褰曪紝鎻掑叆 file token
- 鍏朵粬鏂囦欢 -> 妫€鏌ユ墿灞曞悕锛岃幏鍙栧厓鏁版嵁锛屾坊鍔犱负 file token

### 7. 鎷栨嫿澶勭悊

- 鏂囦欢鎷栨嫿 -> 鑾峰彇鏂囦欢鍒楄〃锛岃繃婊ゆ敮鎸佺殑绫诲瀷锛屾坊鍔犱负 file token
- 鏂囨湰鎷栨嫿 -> 妫€娴嬫槸鍚︿负鏂囦欢璺緞锛屾槸鍒欐坊鍔犱负闄勪欢锛屽惁鍒欐彃鍏ユ枃鏈?
### 8. 鍚庣鏂囦欢瀛樺偍锛坣odeServer锛?
鍦?nodeServer 涓柊澧炴枃浠跺瓨鍌ㄨ矾鐢憋細

| 绔偣 | 鍔熻兘 |
|------|------|
| `POST /file/select` | 鎵撳紑绯荤粺鏂囦欢閫夋嫨瀵硅瘽妗?|
| `POST /file/save-pasted-image` | 淇濆瓨绮樿创鐨勫浘鐗囧埌瀛樺偍鐩綍 |
| `POST /file/create-temp` | 鍒涘缓涓存椂鏂囦欢璺緞 |
| `POST /file/get` | 鑾峰彇鏂囦欢鍏冩暟鎹?|
| `POST /file/upload` | 涓婁紶鏂囦欢鍒板瓨鍌ㄧ洰褰曪紙鍚幓閲嶏級 |

閬靛惊 nodeServer 鐨?`NodeIPCServerUrl` 鏋氫妇 + `LogicStrategyPattern` 娉ㄥ唽妯″紡銆?
### 9. 鏁版嵁娴?
```
鐢ㄦ埛杈撳叆 (tiptap editor)
  鈫?serializeComposerDocument
{ text, tokens[] }
  鈫?缁勮涓?SendMessagePayload
onSubmit(payload)
  鈫?ChatTransport
鍚庣 AI 鏈嶅姟
```

### 10. 涓婚閫傞厤锛圓I Shared Theme锛?
tiptap Composer 鐨勬墍鏈夎瑙夊厓绱犲繀椤婚€傞厤 AI Shared 涓婚绯荤粺锛屼娇鐢?CSS 鍙橀噺鑾峰彇棰滆壊锛?
**涓婚鏈哄埗**锛?- `AiSharedThemeProvider` 缁存姢灞€閮ㄤ富棰樼姸鎬侊紙`Theme.Dark` / `Theme.White`锛?- `UnifiedAiChatPanel` 閫氳繃 inline style 鍦?`PanelWrapper` 涓婃敞鍏?CSS 鍙橀噺锛堝畬鏁?`hsl()` 鏍煎紡锛?- 瀛愮粍浠堕€氳繃 `var(--xxx)` 娑堣垂锛?*涓嶄娇鐢?* `hsl(var(--xxx))` 鍙岄噸鍖呰９

**鍙敤 CSS 鍙橀噺**锛?
| 鍒嗙被 | 鍙橀噺鍚?| 鐢ㄩ€?|
|------|--------|------|
| 鍩虹鑹?| `--background`, `--foreground`, `--card`, `--white` | 缂栬緫鍣ㄨ儗鏅?鍓嶆櫙/鍗＄墖 |
| 鏂囨湰鑹?| `--text-primary`, `--text-desc`, `--text-secondary`, `--text-gray` | 缂栬緫鍣ㄦ枃鏈?token 鏍囩 |
| 涓昏壊绯?| `--primary`, `--primary-light`, `--primary-alpha`, `--text-on-primary` | 閫変腑鎬?鎸夐挳/閾炬帴 |
| 杈规鑹?| `--border-color`, `--border-color-two` | 缂栬緫鍣ㄨ竟妗?token 杈规 |
| 鑳屾櫙灞傜骇 | `--background-secondary`, `--layout-background` | 宸ュ叿鏍忚儗鏅?|
| 鐘舵€佽壊 | `--error` | 閿欒鎻愮ず |
| 閫忔槑鑹查樁 | `--edge-white-alpha-*` | 鎮诞/鍗婇€忔槑鏁堟灉 |

**閫傞厤瑕佺偣**锛?- 缂栬緫鍣ㄥ唴瀹瑰尯鑳屾櫙浣跨敤 `var(--card)`锛屾枃鏈娇鐢?`var(--text-primary)`
- Placeholder 鏂囧瓧浣跨敤 `var(--text-secondary)`
- Token 鑺傜偣鑳屾櫙浣跨敤 `var(--primary-alpha)`锛岃竟妗嗕娇鐢?`var(--border-color)`锛屾爣绛炬枃鏈娇鐢?`var(--text-primary)`
- QuickPanel 娴姩闈㈡澘鑳屾櫙浣跨敤 `var(--card)`锛岃竟妗嗕娇鐢?`var(--border-color)`锛屾偓鍋滈」浣跨敤 `var(--background-secondary)`
- 宸ュ叿鏍忚儗鏅娇鐢?`var(--card)`锛屾寜閽浘鏍囦娇鐢?`var(--text-secondary)`锛屾縺娲绘€佷娇鐢?`var(--primary)`
- JS 灞傞潰鐨勪富棰樻劅鐭ワ紙濡?provider 鍥炬爣 invert锛夌户缁娇鐢?`useAiSharedThemeContext()` + `isDark` 鍒ゆ柇
- 鎵€鏈?styled-components 涓娇鐢?`var(--xxx)`锛岀姝㈢‖缂栫爜棰滆壊鍊?
### 11. 鍒嗛樁娈靛疄鏂界瓥鐣?
**Phase 1 - 鏍稿績鏇挎崲**锛?- tiptap 缂栬緫鍣ㄥ唴鏍?+ ComposerTokenNode
- 搴忓垪鍖?鍙嶅簭鍒楀寲
- 妯″瀷閫夋嫨鍣ㄨ縼绉?- 鐜版湁鍔熻兘閫傞厤锛堣仈缃戞悳绱€佹帹鐞嗗紑鍏炽€丮CP 寰界珷銆佺煡璇嗗簱閫夋嫨鍣ㄣ€丱CR銆丗ileSupportTags锛?
**Phase 2 - 楂樼骇鐗规€?*锛?- 寤鸿闈㈡澘锛園妯″瀷 / #鐭ヨ瘑搴?/ /鍛戒护锛?- 绮樿创澶勭悊锛堥暱鏂囨湰杞枃浠躲€佸浘鐗囦繚瀛樸€佹枃浠跺綊涓€鍖栵級
- 鎷栨嫿澶勭悊
- 鍚庣鏂囦欢瀛樺偍鏈嶅姟

## 鏂规閫夊瀷

| 鍐崇瓥鐐?| 閫夋嫨 | 鐞嗙敱 |
|--------|------|------|
| 缂栬緫鍣ㄦ鏋?| tiptap 3.x | 宸插畨瑁呮牳蹇冧緷璧栵紝杞婚噺鎵╁睍绛栫暐鎴愮啛鍙潬 |
| 鎵╁睍绛栫暐 | 杞婚噺 Composer 鎵╁睍闆?| 杈撳叆鏍忎笉闇€瑕佸畬鏁村瘜鏂囨湰锛堣〃鏍笺€佷唬鐮佸潡绛夛級 |
| 娈佃惤妯″瀷 | 鍗曟钀?+ hardBreak | 搴忓垪鍖栫畝鍗曪紝token 瀹氫綅绮剧‘ |
| Token 娓叉煋 | ReactNodeViewRenderer | 鏀寔 React 缁勪欢娓叉煋锛岀伒娲诲畾鍒?|
| 寤鸿闈㈡澘 | @tiptap/suggestion | tiptap 瀹樻柟鏂规锛屼笌缂栬緫鍣ㄦ繁搴﹂泦鎴?|
| 鏂囦欢瀛樺偍 | nodeServer (Express API) | 閬靛惊椤圭洰 nodeServer 鏋舵瀯瑙勮寖 |
| 妯″瀷閫夋嫨浣嶇疆 | 缂栬緫鍣ㄥ閮ㄥ伐鍏锋爮 | 淇濈暀鐜版湁浜や簰锛屼笉宓屽叆缂栬緫鍣ㄥ唴閮?|
