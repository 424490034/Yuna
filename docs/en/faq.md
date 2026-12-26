# Frequently Asked Questions

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/faq.md)

![Yuna desktop main screen](../assets/软件主界面演示图.png)

*Not sure where to start? Yuna's desktop brings coding agent, Super Agent, and Local Models into one environment.*

## Getting started and choosing

### What exactly is Yuna?

A local-first AI desktop. It brings together coding agent, Super Agent, the Local Models workbench, and a set of desktop tools. The three AI entry points serve different kinds of work; they are not three unrelated pieces of software.

### What is the difference between coding agent, Super Agent, and Local Models?

- **coding agent**: open a local project and complete engineering tasks with an editor, terminal, Git, and an agent.
- **Super Agent**: manage and advance ongoing work with Bots, a board, tasks, memory, and scheduled events; suited to long-running, cross-project work that needs collaboration among several people or assistants.
- **Local Models**: manage models themselves and use them for conversations, writing, evaluation, or other programs.

In short: to edit code, use coding agent; for ongoing follow-up, use Super Agent; to run models locally, use Local Models.

### I am new. Which entry point should I start with?

Configure a working model first, then:

- To have it take part in development: open coding agent, choose a test project, and have it explain the code or make a small change.
- To try a long-running assistant: prepare the Super Agent module, create a Bot and a requirement card.
- To use local models: install the engine module first, then download a model suited to your hardware from the model library.

You do not have to enable every capability at once. Starting with the real task at hand works best.

### What are the AI sidebars in the integrated terminal, browser, and wallpaper window?

They are ambient assistants embedded in the current window. They share conversation, tool, and permission capabilities with coding agent, but carry the context of their setting: the terminal sidebar refers to current output and working directory, the browser sidebar to the active tab plus page elements you select, and the wallpaper sidebar can manage wallpapers and related settings. They can also analyze code within authorized workspaces and tools; use coding agent when you need multi-file edits, tests, and diff review. See [Ambient AI sidebars](sidebar-ai.md).

## Models and hardware

### Are local models really offline?

Model loading and inference themselves can run locally; downloading a model requires a network, and web search, cloud models, and rented instances use external services. When those features are not enabled, local conversations can work offline. It depends on whether you have enabled capabilities that access the external network.

### Can I use local models without a discrete GPU?

You can try smaller models or CPU inference, but speed and the size of model you can run will be limited. Whether a model can load depends on the engine backend, available memory, VRAM, and quantization; using the estimates in the model details to decide first saves more time than repeated attempts.

### Why are local models slow or failing to load?

Check first: whether the engine module is correctly selected, whether the model and engine are compatible, whether VRAM/memory is sufficient, whether the context is set too large, whether GPU offloading is reasonable, and whether the instance has finished loading. Looking at runtime status and logs, then lowering quantization or model size, is often more effective than further tweaking prompts.

### Why is there no way to add a provider on the "Cloud" page?

The "Cloud" page of the Local Models workbench reuses models already configured and enabled in coding agent. Enable the models you want in coding agent's model settings first, then come back and check them. It does not ask you to enter provider information a second time.

### Can I use local, cloud, and rented models at the same time?

Yes. They can appear in the same model selector for different tasks. When a model is unavailable, it is reported explicitly and another is not quietly substituted, so cost, privacy, or the source of a result does not change without your knowledge.

### When does a knowledge base join an answer automatically?

In coding agent, a knowledge base must first be mounted to a project or conversation and enabled for recall. On a new direct question, the system automatically brings a small number of relevant passages into the current turn according to your minimum relevance, snippet count, and character budget. Setting the count to 0 turns off automatic recall, but the agent can still search mounted knowledge bases deliberately. Knowledge bases and documents selected temporarily affect only the current turn. Unmounted knowledge bases are neither recalled nor read.

### Will it write to the knowledge base after an answer ends?

Only if the mount allows writeback. Each mount can choose "Recall only," "Review before write," or "Direct write." Review before write creates candidates that need approval, editing before approval, or rejection; direct write happens automatically only when confidence reaches the policy threshold. Writeback only stores AI notes and does not modify source material. Updates have version-conflict protection, failed jobs can be retried, and writeback status and results do not enter the main conversation context.

## Modules and installation

### Why does the installer not include the Local Models engine and Super Agent?

They are designed as independent runtime modules, installed separately for the platform, architecture, and version, and loaded only after the application verifies them. This reduces the main app's size and also allows the engine to update independently. Model weights in particular should not be bundled into the installer, because size, hardware compatibility, and licensing all vary by choice.

### On first open, I only see a page for selecting a module. What should I do?

This means no runtime module is configured yet. Obtain a trusted module that matches the app version and platform and select its directory on that page; the main interface opens only after verification passes. Do not use modules of unknown origin or ones that ask you to bypass verification.

### What does this public repository contain?

This public repository provides Yuna product documentation and public screenshots only. It does not contain application source code, build instructions, development conventions, or installers. For installation and downloads, refer to the project's official release channels.

## Data and security

### Are my project files and conversations uploaded?

Local files are not uploaded automatically. Only when you choose a cloud model, enable a tool that needs the network, or connect an external service is the context required for the task sent to the corresponding service. With local models, local document indexes, and local tools, the corresponding processing stays on the machine. In any case, it is advisable not to put passwords, private keys, or real credentials into prompts or publicly shared documents.

### Will an agent ask me before editing code or running commands?

The default policy for new agents is "Always run"; it does not ask first every time. In "Settings → Execution & safety", change it to "Allow within rules" or "Ask every time" according to the project's risk, and review tool permission rules and restricted folders. Whatever the mode, it is advisable to work under version control and check diffs and test results before accepting changes.

### Can Super Agent access my whole computer and every workspace?

No. It works within bound workspaces and the tools it has been granted. Assistants without a bound workspace are not dispatched IDE development tasks. Computer operations, external channels, and write operations all need the corresponding configuration and permissions. Least privilege is more reliable than fixing things afterward.

## Usage and boundaries

### What is the difference between coding agent and "Coding" in Local Models?

The Coding page in Local Models is a code Q&A and generation interface for a local or selected model, suited to explaining, proposing solutions, and writing snippets. coding agent can open a real project, read multiple files, edit code, run terminal commands, produce diffs, and be verified by tests. For engineering tasks, use coding agent; for offline code questions, Local Models can help.

### Can work continue after I close the app?

It depends on the type of work. Terminal sessions are designed to survive window close; Super Agent's tasks and requirements have persistent state; creative projects in Local Models save history. But model generation usually needs the application to keep running; closing it does not guarantee that a generation in progress will complete. Whether tasks on external services continue depends on the service.

### Why does AI still give wrong answers?

Models predict output from available information and may misread context, miss a file, or state something wrong with confidence. Yuna reduces risk through tools, diff review, tests, retrieval sources, permissions, and observability, but cannot eliminate it. For important results, ask for verification and make the final judgment yourself.

### Where can I learn more?

Choose a topic from the [documentation index](README.md), or go back to the [README](../../README.en.md) for the overview. Features are subject to the actual interface of the current version; if documentation and interface differ, the interface's behavior is authoritative.

Continue reading: [Design Overview](design.md) · [coding agent](coding-agent.md) · [Super Agent](super-agent.md) · [Local Models](local-models.md)
