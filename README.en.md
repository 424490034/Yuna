<div align="center">

# Yuna

**Bring AI out of the chat box and into a desktop where it can do real work.**

Coding, long-running assistants, and local models sit on one desktop and draw on the same local data and composable models and tools.

[简体中文](./README.md) · [English](./README.en.md)

</div>

![Yuna desktop main interface](docs/assets/软件主界面演示图.png)

Yuna is a local-first AI desktop environment. It does not confine AI to a single chat box: when you need to read code, change a project, or run tests, there is coding agent; when you want an assistant to keep following multiple projects, remember your preferences, and wait for your decisions, there is Super Agent; and when you want the model to stay entirely on your own computer, there is the Local Models workbench.

They are not three unrelated applications. They share one desktop, model and tool capabilities, and your local workspace; each is simply designed around a different kind of work. Permissions, memory, and data boundaries still depend on the particular entry point.

## What Yuna sets out to solve

Using AI through a chat window alone usually runs into four breaks:

| Break | Common symptom | Yuna's approach |
| --- | --- | --- |
| **Context break** | You have to paste code and background again every time; AI cannot see the whole project | Center on the local workspace and real files, so changes, verification, and context stay with the project |
| **Work break** | After getting advice, you still have to copy it into an editor, a terminal, and Git yourself | coding agent brings editing, terminal, Git, and agent conversation into one working environment |
| **Time break** | Once the conversation ends, follow-ups, scheduled tasks, and decisions awaiting you disappear with it | Super Agent carries ongoing work through requirement cards, tasks, memory, and scheduled events |
| **Data break** | Content must be uploaded to the cloud, and nothing comes with you when the service shuts down | Projects, sessions, and models are saved locally first; cloud capabilities are opt-in, and local models can run on their own |

Of course, local-first does not mean local-only. Yuna also does not ask you to choose between privacy and capability: local models offer control, offline use, and no per-call inference fees; cloud models add more capable options; and renting compute adds a flexible middle ground between the two.

## Three entry points, three ways to work

| Entry point | What it is | When it fits | Learn more |
| --- | --- | --- | --- |
| **coding agent** | An AI development environment built around local code repositories, with an editor, agent conversation, terminal, and Git | Understanding code, implementing features, troubleshooting, reviewing changes, and completing engineering tasks that need tools and verification | [coding agent](docs/en/coding-agent.md) |
| **Super Agent** | An assistant platform where Bots, group chats, a requirements board, tasks, memory, and automation collaborate over the long term | Driving work across projects, assigning and following up on tasks, handing decisions to people, and handling repetitive work | [Super Agent](docs/en/super-agent.md) |
| **Local Models** | A workbench for downloading, loading, evaluating, and using local models, with vertical applications such as writing and a compatible API | Local inference, private document Q&A, creative work and research, tuning models to your hardware, and serving models to other tools | [Local Models](docs/en/local-models.md) |

If you want to see how they fit together first, read [Design Overview](docs/en/design.md); if you are eager to get started, jump to [Quick Start](#quick-start).

The integrated terminal, browser, and wallpaper window also have an **ambient AI sidebar** on the right. They share the same conversation and tool capabilities, but take the terminal output, current page, or wallpaper actions as their on-site context; they can also analyze code within the permissions granted. See [Ambient AI sidebars](docs/en/sidebar-ai.md).

---

## coding agent: Putting code tasks in a real workspace

coding agent is not "a chat window with syntax highlighting." What opens is an actual project: where the files come from, what the model read, which lines it changed, what commands it ran, and whether the results passed should all be visible in one place.

| Welcome and workspace | Editor |
| --- | --- |
| ![coding agent welcome screen](docs/assets/ide-欢迎界面.png) | ![coding agent editor](docs/assets/ide-editor界面.png) |
| **Agent panel** | **Built-in terminal** |
| ![coding agent agent panel](docs/assets/ide-agent界面.png) | ![coding agent terminal](docs/assets/ide-全能终端.png) |

**It does more than hand you an answer.** You can state a goal in the conversation and let the agent read the project, plan steps, call tools, and edit files; or you can take over in the editor yourself, or let the agent continue from changes you have already made.

**It makes changes reviewable.** Agent edits go into a diff view, Git status and commit controls sit right beside them, and the terminal is where tests, builds, and real commands run. Being visible, reversible, and verifiable matters more than "the AI says it is done."

**It works alone or as a team.** A session can switch agents and models; complex tasks can go to an agent team that divides planning, implementation, and review, with a task view to follow the process.

**It is extensible.** Skills capture reusable ways of working; MCP connects external tools and data; plugins extend the interface and runtime; rules and workspace instructions keep the agent aligned with project conventions.

**It connects five design themes into one working chain.** Intent recognition decides what is needed; task orchestration assigns agents and subtasks; conversation management keeps the process revisitable; knowledge bases supply the basis for judgment; and workflow tools carry actions through to verification.

**Knowledge bases mount first, then work proactively within their granted scope.** Once a knowledge base is mounted to a project or conversation and enabled for recall, each question automatically brings in a few relevant passages within your relevance and budget settings. After an answer ends, reusable conclusions can be submitted for review or written straight back according to the mount's write mode.

**It acts under the permissions you set.** Confirmation for commands and file writes is configurable under "Execution & safety"; new agents default to "Always run" and can be changed to "Allow within rules" or "Ask every time". Rules, tool permissions, and restricted folders still apply, so it is worth reviewing the settings before you start.

> Good for: completing development tasks in one or more local directories and reviewing the results yourself.
>
> Not for: treating it as an auto-committing machine that runs with unlimited permissions and needs no review.
>
> Read more: [coding agent features and design](docs/en/coding-agent.md)

## Super Agent: Keeping assistants working instead of starting over

A single conversation solves "help me figure this out this time." Super Agent goes one step further: **it turns what needs to be done into persistent work objects and lets assistants advance them.**

You can create Bots with a name, responsibilities, an avatar, and a workspace, or place them in a group chat to collaborate. Things to be done can go onto the **requirements board**: cards have a status, a project, and a number, and you can see whom a card is waiting on and where it is stuck. Each Bot also has a set of ever-accumulating work panels on its right side:

- **Computer**: watch and control the computer screen it is working on, and take over when needed.
- **Tasks**: break a piece of work into trackable steps and see progress and results.
- **Knowledge base and Skills**: store reference material and distill effective practices into Skills you can reuse.
- **Schedules and events**: do things on a schedule or respond to events from external sources.
- **Memory and details**: remember confirmed facts, preferences, and agreements, and manage the Bot's own responsibilities and workspace.

**What matters is not the number of features but whether work can continue.** A task handed over today still shows its progress tomorrow; things that need your approval go into "Waiting for you"; after a restart, the work does not fall back to a chat log that has to be explained all over again.

> Good for: cross-project, long-running work that involves multiple assistants or needs human sign-off.
>
> Limits: Super Agent is a coordinator, not a superpower. Whether it can complete the work depends on the model, tools, workspace binding, and permissions granted.
>
> Read more: [Super Agent features and design](docs/en/super-agent.md) · [How Super Agent and coding agent work together](docs/en/super-agent-coding-agent.md)

## Local Models: Your own models, on your own terms

The Local Models entry is not simply an "offline chat mode"; it is a complete model workbench.

**Get models.** Discover, download, or import models suited to your machine in the model library, and convert or quantize them when needed. At runtime, the engine comes as a separate module and the model files are kept separate; the installer does not bundle huge engines and weights.

**Fit models to your hardware.** Before loading, check VRAM and memory estimates and adjust context length, GPU offloading, cache, and sampling settings; save them as presets so you do not have to guess the parameters again next time.

**Use the same model for different tasks.** These include coding conversations, long-form fiction, interactive adventures, reverse-engineering exercises, local document Q&A, image and video understanding, dataset construction, and writing benchmarks. They are not isolated demos but applications that share the model library, task state, and result records.

**Turn models into infrastructure.** A built-in compatible API service lets other tools that support custom model sources call local models; the "Cloud" page reuses models already enabled in coding agent; and when needed, rented GPU instances can join the model pool.

**Measure instead of guessing.** Inspect runtime status and logs, build datasets, run benchmarks, and record results to compare models, quantizations, and parameter settings.

> Good for: people who want control over their data and models, have suitable hardware, and need substantial local inference or reproducible experiments.
>
> Limits: local inference capability and speed depend on the model and hardware; first use requires separately installing and selecting a trusted engine module.
>
> Read more: [Local Models features and design](docs/en/local-models.md)

## Desktop and terminal

<table>
<tr>
<td width="50%"><strong>Desktop environment</strong><br/>A Windows 11-style desktop, Start menu, taskbar, side panel, widgets, and window management. File and system interactions within the app happen in one desktop.</td>
<td width="50%"><strong>Dynamic wallpaper</strong><br/>Places video wallpaper beneath desktop icons without blocking the mouse or icons; keeps checking that the wallpaper layer is healthy, can pause during full-screen games or apps, and resumes afterward.</td>
</tr>
<tr>
<td><img src="docs/assets/软件主界面演示图.png" alt="Yuna desktop environment"/></td>
<td><img src="docs/assets/桌面壁纸演示图.png" alt="Dynamic desktop wallpaper"/></td>
</tr>
</table>

Everyday tools also include a browser, file explorer, downloads, screen capture and recording, audio/video conversion, system monitoring, clipboard, file sharing, DLNA casting, and terminal. The terminal is not a demo output box but a real command-line session: you can open multiple terminals in parallel, sessions can outlive a closed window, and reopening one shows its previous output and any programs still running.

![Integrated terminal](docs/assets/集成终端演示图.png)

For the full list and design notes, see [Desktop, Terminal, and Ambient AI](docs/en/desktop-and-assistant.md).

## Design principles

Yuna's product design follows a few stable principles:

1. **Different entry points, one foundation.** Coding, long-running work, and local models share models, tools, and local data, but are not forced into a single chat box.
2. **The workspace is the source of truth.** Code, documents, and task results come from real local files, not from what the model remembers "should" be there.
3. **Agents advance the work; people make the decisions.** Important operations are visible, pausable, confirmable, and recoverable; automation can be adjusted per project and remains subject to rules and permission boundaries.
4. **Local first, cloud when needed.** Capabilities that can stay on the machine are not uploaded by default; cloud models or remote compute are enabled explicitly when needed.
5. **Capabilities come from reusable assets.** Skills, rules, knowledge, memory, and project conventions can be accumulated, reviewed, and moved, rather than re-prompted from scratch every time.
6. **Observability enables improvement.** Task processes, model usage, terminal output, and change results all leave records you can inspect.

For how these principles shape the architecture and key trade-offs, see [Design Overview](docs/en/design.md).

## Quick Start

### First use

> This repository publishes product documentation and public screenshots only. It does not contain application source code, installers, or development and build instructions. For installation and downloads, refer to the project's official release channels.

The Yuna desktop experience currently primarily targets Windows 11. Once you have obtained and launched the app through official channels, you can start like this:

1. **Configure a model.** Open model settings and add an available model service and model. If you are using cloud models only, you are ready to start at this point.
2. **Choose an entry point.** Open coding agent to work on a project; to have an assistant follow work over time, prepare the Super Agent runtime module before using Super Agent.
3. **Prepare optional runtimes.** For offline use, install the trusted local model engine module separately and select it on first open. Super Agent is also loaded through the app's module entry point. Neither runtime is bundled with the installer.
4. **Start with a real task.** Ask coding agent to explain a piece of code, or create a small card in Super Agent. Use concrete work to become familiar with permissions, tasks, and results before expanding your use.

## Learn more

| Document | Why read it first |
| --- | --- |
| [coding agent: An AI development environment in your workspace](docs/en/coding-agent.md) | Starts with a single code task and explains how agents, teams, tools, permissions, and change review work together |
| [coding agent: Conversations, branches, and context](docs/en/coding-agent-conversation.md) | Modes, conversation branches, rewind, and compaction — what the model can see this turn |
| [coding agent: Teams, subtasks, and background tasks](docs/en/coding-agent-collaboration.md) | When to form a team, assign tasks, wait on long commands, and review delivery |
| [coding agent: Skills, plugins, MCP, and rules](docs/en/coding-agent-extensions.md) | Distinguish reusable methods, tool extensions, external connections, and project constraints |
| [coding agent: Permissions, rules, and execution boundaries](docs/en/coding-agent-security.md) | Three confirmation levels, rule priority, restricted directories, and cost budgets |
| [coding agent: Knowledge bases, recall, and writeback](docs/en/coding-agent-knowledge.md) | Mounting, automatic recall, writeback review, and separate read/write authorization |
| [coding agent: Workspace, editor, and project navigation](docs/en/coding-agent-workbench.md) | Multi-folder workspaces, explorer, tabs and splits, quick open, search, and Problems |
| [coding agent: Change review, rollback, and Git](docs/en/coding-agent-review.md) | Diffs, pending patches, keep/undo by block, staging and commits, and three layers of rollback |
| [coding agent: Built-in browser, page preview, and traffic capture](docs/en/coding-agent-browser.md) | Page preview and agent interaction, request and hook capture, browser environment, and authorization boundaries |
| [Super Agent: A platform for assistants that keep working](docs/en/super-agent.md) | Understand how Bots, group chats, requirement cards, projects, tasks, and automation fit together |
| [How Super Agent and coding agent work together](docs/en/super-agent-coding-agent.md) | Workspace binding, development delegation, delivery evidence, concurrency, recovery, and approval states |
| [Local Models: A model workbench and inference infrastructure](docs/en/local-models.md) | The complete path from acquiring models and fitting them to your hardware to creative work, evaluation, and a compatible API |
| [Desktop, Terminal, and Ambient AI](docs/en/desktop-and-assistant.md) | A full tour of the desktop environment, dynamic wallpaper, integrated terminal, ambient AI, and everyday tools |
| [Ambient AI: Sidebars in the terminal, browser, and wallpaper window](docs/en/sidebar-ai.md) | What context each of the three sidebars receives, how they analyze code and manage wallpapers, and the shared permission boundaries |
| [Design Overview](docs/en/design.md) | The shared design language, boundaries, and trade-offs behind the three entry points |
| [Frequently Asked Questions](docs/en/faq.md) | Choosing an entry point, models, modules, privacy, and common questions |

English documentation: [Documentation index for English readers](docs/en/README.md).

## Documentation feedback

You are welcome to point out content that is inaccurate, missing, or out of date. When giving feedback, name the page or section and include your use case and what you expected. This repository is for product documentation only; it does not discuss implementation details, build methods, or internal development conventions.

## License

MIT © [xuli](https://github.com/424490034)
