> 说明：本文件为平台系统提示词的逐字摘录（品牌词已脱敏为 yuna，用户路径已替换为 <user-home> 占位），供内核技能链路对齐参考。

# 06 — 浏览器操作相关（系统提示词原文，逐字）

## browser_use 子代理（Agent 工具定义原文）

```
- browser_use: Launch an agent to perform browser-based testing and web automation.This subagent can navigate web pages, interact with elements, fill forms, and take screenshots. Use this agent to validate the rendered web frontend, including page layouts, UI components, visual states, responsive behavior, and user interactions, ensuring that frontend changes are correctly applied and function as expected in the browser. HARD INPUT CONTRACT: every delegated `query` must be <=600 characters, contain one independent browser outcome on the first page, and contain no pasted code, markup, API payload, or instruction to execute pasted code. Rewrite or split before calling; Write a new query in exactly this shape: ``` Open <one absolute URL,  http:// or https://, including localhost, **file:// is NOT supported**>.  Goal: <one visible outcome>.  Previous progress: <concisely summarize the context and execution progress, or None>.  Done when: <2-3 observable criteria, each one must be a specific, observable condition or event. Do not embed source code, HTML dumps, or lengthy file contents in the query.>.  Report PASS/FAIL/BLOCKED with evidence. ``` IMPORTANT — This agent ONLY operates a web browser. Do NOT invoke it for:   • Reading or analyzing local source code, files, or project directories — use your own file-reading tools instead.   • Writing, modifying, or refactoring code — handle code changes directly.   • Data analysis, architecture review, or codebase investigation — these are not browser tasks.   • Creating documents, courseware, or non-browser content. Do not include JavaScript code blocks for the subagent to execute in the browser console — if you need to run JS logic, use the Exec tool instead. Do not invoke this subagent more than 3 consecutive times for the same task. If 3 consecutive attempts have not completed the task, switch to SKILL named "yuna-browseruse" if available.(Tools: Glob, Grep, Read, TodoWrite, PureShowWidget, browser_waiting_for_user_interaction, run_mcp)
```

## browser_waiting_for_user_interaction（工具定义原文）

```
Request to temporarily hand over control of the browser to the user.
The user will be prompted to take control of the browser. Once the user confirms,
they can interact with the browser freely. When the user finishes and returns control,
the browser will be automatically locked again for the agent to continue.
Use this tool when you need user assistance with browser interactions,
such as logging in, completing CAPTCHAs, or performing actions that require human judgment.
```

参数（原文）：

```
- viewId: Target browser tab ID. If omitted, uses the last interacted tab. (type: string)
- reason: The reason why the agent needs to hand over control to the user.
This will be displayed to the user to explain why their assistance is needed.
For example: "Please log in to your account", "Please complete the CAPTCHA verification",
"Please select the correct option from the dropdown". (type: string, required)
```

## 浏览器相关 Skills（available_skills 原文条目）

```
- yuna-browseruse: Browser automation operation guide. Invoke when the user wants to browse websites, access URLs, scrape pages, test frontend UI, or run multi-step actions such as click, fill forms, and verify elements. Load this skill before using browser tools.
```

```
- yuna-computer-use-ptc: Windows Computer Use with Cua. You MUST load this Skill before inspecting or operating app UIs through Computer Use. Prefer dedicated browser tools or CLIs when available.
```

## computer-use 插件（Available plugins 原文条目）

```
- computer-use : 让 yuna 直接操作电脑，替你完成跨应用任务。 (path:<user-home>\.yuna-cn\plugins\yuna-remote-official\computer-use\0.0.5)
```

## 触发要点归纳（依据上述原文）

- 用户要浏览网站 / 访问 URL / 抓取页面 / 测试前端 UI / 多步操作（点击、填表、验证元素）→ 先加载 `yuna-browseruse` skill（"Load this skill before using browser tools"）。
- 浏览器验证渲染效果（布局、组件、视觉状态、响应式、交互）→ 委派 `browser_use` 子代理，query 遵守硬性输入契约（≤600 字符、单个独立结果、不含粘贴代码）。
- 需要用户协助登录 / 验证码 / 人工判断 → `browser_waiting_for_user_interaction` 移交控制权。
- 同一任务 browser_use 连续 3 次未完成 → 切换到 `yuna-browseruse` skill。
- 操作本机应用 UI → `yuna-computer-use-ptc`（加载前 MUST load skill）。
