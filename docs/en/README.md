# Yuna Documentation

[Back to README](../../README.en.md) · [简体中文](../zh/README.md)

Yuna brings coding agent, Super Agent, and the Local Models workbench into one desktop. This documentation does not cover implementation details; instead it explains what each capability solves, who it is for, how the pieces combine, and the product design trade-offs behind them.

| Document | What you will learn |
| --- | --- |
| [coding agent: Completing engineering tasks in your workspace](coding-agent.md) | From opening a project to accepting changes; five design themes — intent recognition, task orchestration, conversation management, knowledge bases, and workflow tools; knowledge mounts, proactive recall, and reviewed writeback; agent teams, MCP, terminal, Git, permissions, and limits |
| [coding agent: Conversations, branches, and context](coding-agent-conversation.md) | How modes express intent; conversation branches, rewind, and what the model can see after compaction |
| [coding agent: Teams, subtasks, and background tasks](coding-agent-collaboration.md) | When to work alone or form a team; subagents, role review, task board, and long background tasks |
| [coding agent: Skills, plugins, MCP, and rules](coding-agent-extensions.md) | How reusable methods, tool extensions, external connections, and project constraints each contribute |
| [coding agent: Permissions, rules, and execution boundaries](coding-agent-security.md) | Three confirmation levels, tool permission rules, restricted directories, cost budgets, and human responsibility |
| [coding agent: Knowledge bases, recall, and writeback](coding-agent-knowledge.md) | Mounting, proactive recall, writeback review, and separate authorization for reading and writing |
| [coding agent: Workspace, editor, and project navigation](coding-agent-workbench.md) | Multi-folder workspaces, explorer, tabs and splits, quick open, search, and Problems |
| [coding agent: Change review, rollback, and Git](coding-agent-review.md) | Diffs, pending patches, keep/undo by block, staging and commits, and three layers of rollback |
| [coding agent: Built-in browser, page preview, and traffic capture](coding-agent-browser.md) | Page preview and agent interaction, request and hook capture, browser environment, and authorization boundaries |
| [Super Agent: Keeping assistants working](super-agent.md) | How Bots, group chats, requirement cards, projects, tasks, computer, knowledge base, Skills, schedules, events, memory, and observability work together |
| [How Super Agent and coding agent work together](super-agent-coding-agent.md) | Workspace binding, delivery evidence, concurrency conflicts, disconnect retries, approval states, and permission boundaries |
| [Local Models: Your own models, on your own terms](local-models.md) | The full life of a model from download to serving; coding, writing, adventure, reverse-engineering exercises, document Q&A, datasets, benchmarks, and compatible API; the boundary between local and cloud |
| [Desktop, Terminal, and Ambient AI](desktop-and-assistant.md) | Desktop environment, dynamic wallpaper, integrated terminal, ambient AI, and everyday tools |
| [Ambient AI: sidebars in the terminal, browser, and wallpaper window](sidebar-ai.md) | What context each sidebar receives, how they analyze code and manage wallpapers, and the shared permission boundaries |
| [Design Overview](design.md) | Why the product is split into separate entries; which principles are shared; the thinking on reliability, permissions, and extensibility |
| [Frequently Asked Questions](faq.md) | Choosing an entry point, models and hardware, module installation, offline use and privacy, and common misconceptions |

> This documentation describes product ideas and ways of using them. The interface, options, and available capabilities may change between versions; refer to the version you are using.

The README is the product overview; this directory is the manual to read when you want to go deeper. The documentation is written for users and people interested in the product and does not cover internal implementation details.
