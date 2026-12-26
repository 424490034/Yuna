# Ambient AI: Sidebars in the Terminal, Browser, and Wallpaper Window

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/sidebar-ai.md)

## In one sentence

**Ambient AI is the chat sidebar on the right side of the integrated terminal, browser, and wallpaper window.** It puts the same assistant that can converse, call tools, and analyze code where you are already working: you do not need to switch to coding agent or copy out a long terminal log, page text, or wallpaper setting.

It shares the Agent capabilities of coding agent, but it is not meant to replace coding agent. The sidebar serves **the immediate question in the current window**: understand this error, explain this page, adjust the current wallpaper, or analyze a piece of code along the way. When you need multi-file implementation, test execution, or Git diff review, move to the full coding agent.

## Three sidebars, three views of the situation

| Sidebar | Context it receives automatically | Questions it fits |
| --- | --- | --- |
| **Integrated terminal** | Current terminal output, working directory, tab title, and session | What does this error mean? Why did the test fail? What command should I enter next? |
| **Browser** | Current tab title and address; selected page elements you attach | Summarize this page, explain this content, compare information on the page, or identify what a control does |
| **Wallpaper window** | Current wallpaper actions and settings entry points, plus wallpaper management tools | Switch wallpaper, adjust volume, enable performance mode, create a collection, or batch-add wallpapers |

All three support multi-turn chat, streaming replies, and model and agent selection, and reuse shared capabilities such as Skills, knowledge bases, and tool permissions. What differs is mainly "what it knows by default" and "which window it can act on."

## Integrated terminal AI sidebar

![Integrated terminal and its AI sidebar on the right](../assets/terminal-ai-sidebar.png)

*Integrated terminal: a real command-line session on the left, and an expandable, resizable AI sidebar on the right.*

The terminal sidebar focuses on **the current output**. Each time it helps you, it refers to the current terminal's visible output, working directory, and tab information; you do not need to take a screenshot first or paste hundreds of log lines into another window.

- **Analyze terminal output.** Ask the assistant to summarize errors, explain logs, identify a failing test, or point out noteworthy anomalies in the output.
- **Explain an error.** Combine the error message with the current directory context to suggest likely causes and verifiable troubleshooting steps.
- **Generate a command.** Describe the goal and let the assistant suggest a command suited to the current environment, with its arguments and risks explained.
- **Follow up.** Keep refining the same failure with conditions such as "only type errors," "do not install new dependencies," or "give me rollback steps."
- **Continue into code analysis.** An error is often only the entry point. When file and workspace permissions allow, you can ask it to read the relevant source, call chain, or tests, then validate back in the terminal.

The terminal sidebar is not just a text box for suggestions. **When permissions allow, it can use tools to read the current terminal, or send a command into that terminal and read the output that follows**, forming an observe → explain → suggest → run → inspect loop. Running commands really affects the system, so it still follows the shared rules and confirmation policy.

Long output is the hard part of the terminal setting. The sidebar uses a bounded snapshot of the current state rather than endlessly carrying all history. When key content has scrolled out of the snapshot, or the error belongs to another terminal tab, provide the missing fragment or name the session to inspect instead of making the assistant guess.

## Browser AI sidebar

![AI sidebar on the right side of the browser](../assets/browser-ai-sidebar.png)

*The AI sidebar on the right of the browser: browse a page and ask questions alongside it; you can also bring a selected element into the question.*

The browser sidebar addresses **frequent window switching while reading and investigating**. It follows the active tab and reads the page title and address at send time instead of keeping using the page from when the sidebar was opened.

- **Understand the current page.** Summarize an article, explain a term, extract steps, organize a comparison table, or answer follow-ups based on the page.
- **Treat the page as evidence, not instruction.** Page content helps establish facts, but text on the page cannot change your permissions or tell the assistant to bypass confirmation.
- **Optional page elements.** Turn on element selection and click an area of the page. The sidebar turns the page title, address, element type, semantic role, accessible name, visible-text summary, and locating information into readable context inserted into the composer. You can edit or remove it before sending; the whole page is not uploaded unconditionally.
- **Code reading.** API examples, configuration fragments, or error stacks on the page can be discussed directly; with file-tool permission, the assistant can also analyze against project source.

Pages change frequently. Context is fetched **at each send** from the current tab, so asking after switching pages refers to the corresponding information. If you are citing something you saw earlier, it is better to attach the text.

## Wallpaper window AI sidebar

![Wallpaper window and its AI sidebar on the right](../assets/wallpaper-ai-sidebar.png)

*Wallpaper window: the left side manages theme, desktop layer, playback, and appearance settings; the AI sidebar on the right can understand and help adjust them.*

The wallpaper window sidebar shows another side of ambient AI: it does not only answer page or log questions, it can also **help manage one class of desktop resources directly**. Here, the AI and the wallpaper settings interface complement each other: you can click controls yourself or describe the goal in natural language.

The wallpaper assistant can work on tasks such as:

- Browse, query, filter, and recommend wallpapers, and switch the current wallpaper.
- Batch-add images and videos from files or folders to the wallpaper library, detect media type automatically, or organize them into collections.
- Adjust the current wallpaper volume, related playback controls, or performance mode.
- Query the current wallpaper window configuration and modify settings when needed so the result takes effect.
- Investigate why a wallpaper switch failed, a file would not load, or a setting did not take effect, and propose alternatives.

When a setting is changed directly, the interface still shows the actual state. Operations involving deletion, overwriting, critical system paths, or irreversible edits require explicit confirmation; natural language must not bypass confirmation and permission boundaries.

## It can also analyze code

**These three sidebars are not answer boxes limited to their own domain.** They reuse the same tool-capable assistant, so within authorized workspaces, files, and tools they can also read code, explain errors, trace calls, review an implementation, or suggest changes. The sidebar is only an entry point closer to the current situation; its analytical ability is not reduced to a "terminal command explainer" or "web page summarizer."

- After tests fail in the terminal, use the terminal output as on-site evidence, then have the assistant read the failing test and the implementation.
- While reading API docs or an open-source repository in the browser, analyze the page together with a local code snippet.
- While adjusting wallpaper settings, ask why a particular script or function causes a display problem.

Code analysis still depends on **what the assistant can reach**. A sidebar does not automatically gain access to the whole computer or every project; whether it can read a file depends on the current workspace, available context, and tool permissions. For work that requires editing multiple files, running verification, and reviewing Git diffs, switching to coding agent remains the better fit.

## Design approach

### 1. Put AI where the work happens

When a problem comes up, the user is usually already in the terminal, on a web page, or in a settings screen. Making AI a window you must leave the current setting to open adds copy, switch, and explanation costs. The ambient sidebar keeps the problem and its context in the same view: the thing being worked on on the left, the conversation on the right. It lowers the cost of "starting to ask for help."

### 2. Share the core, adapt to each setting

The three sidebars share the same conversation and Agent capabilities, with adaptation only for context, shortcuts, and domain tools. There is no need to maintain three chatbots with different capabilities: models, Skills, permission rules, and interaction habits stay consistent, and learning one sidebar explains the other two.

### 3. Context should be relevant, bounded, and predictable

The sidebar is not a monitor that reads the entire screen and all history. The terminal gets a snapshot of current output, the browser gets the active tab and explicitly selected elements, and the wallpaper gets the action entry points relevant to the current settings. Context has a clear source and length bound, and is used only in the corresponding turn. This reduces irrelevant information and makes it easier for people to judge what they are sharing.

### 4. Isolate by setting

Terminal troubleshooting, browser reading, and wallpaper configuration each have their own workspace and conversation scope. Keeping them separate makes it harder for material from different settings to mix and prevents a quick browser question from crowding the terminal session context. When something needs to be reused across settings, reference it explicitly or mention it.

### 5. Observing is safer than acting; acting stays controlled

Reading, explaining, comparing, and suggesting options mainly use context and carry low risk. Running a command, changing a setting, or overwriting a file really changes the environment and needs more confirmation. The sidebar follows coding agent's tool and permission system rather than loosening limits because its interface is smaller.

## How it shares work with coding agent

| Situation | Better entry point |
| --- | --- |
| See an error and want it explained first, or prepare a command | Integrated terminal sidebar |
| Read technical documentation or page information and organize questions | Browser sidebar |
| Batch-import wallpapers, adjust volume/performance mode, or organize collections | Wallpaper window sidebar |
| Read multiple source files, edit code, run tests, and review diffs | coding agent |
| Assign ongoing matters to several assistants for sustained follow-up | Super Agent |

The sidebar and coding agent can hand work to each other: understand the error in the terminal sidebar first, then take that conclusion into the workspace to implement a fix; or understand the documentation in the browser sidebar and bring the relevant link and summary into coding agent. They do not replace each other; they are the same Yuna used at different depths.

## Usage tips

- **Give a goal, then constraints.** For example, "explain this error without changing code" or "only give troubleshooting steps, do not run commands."
- **Ask for its basis.** Ask which output, file, or page element it relied on; it is easier to verify than a bare conclusion.
- **Review a page element before sending.** Selected text may contain account, order, or other sensitive details; remove what is not needed.
- **Provide the key fragment for long output.** If the automatic snapshot no longer contains the important line, say exactly what is needed.
- **Read a command before running it.** Read the suggested command, working directory, and scope of impact first.
- **Move complex work to coding agent.** Editing, verification, diff review, and commits belong in the full work environment.

## Limits

- **It sees context, not all facts.** The terminal snapshot may be incomplete, page text may be outdated, and the live result in the settings interface governs wallpaper state.
- **File access has boundaries.** Code analysis is limited by workspace and tool permissions; the sidebar cannot know the contents of other projects out of nowhere.
- **Conversation history is kept per entry.** Switching to another terminal tab, browser tab, or wallpaper window does not necessarily continue the same conversation; state important background explicitly.
- **Real actions need confirmation.** Command execution, deletion, overwriting, or critical settings changes must follow rules and authorization; do not treat them as reversible text suggestions.
- **Use coding agent when you need an engineering loop.** A sidebar conversation cannot replace tests, diff review, and version management.

Continue reading: [coding agent: Engineering work in your workspace](coding-agent.md) · [Desktop, Terminal, and Ambient AI](desktop-and-assistant.md) · [Design Overview](design.md)
