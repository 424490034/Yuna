# coding agent: Skills, plugins, MCP, and rules

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-extensions.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**coding agent's capability is not one hard-coded prompt.** Skills provide reusable ways of working, plugins and MCP extend tools and interfaces, and rules and project instructions define constraints that must not be crossed; each solves a different problem and they combine as needed.

## What each extension type provides

| Capability | What the agent gains | Good fit |
| --- | --- | --- |
| **Skills** | A repeatable method with supporting material | Release checklists, troubleshooting steps, code review methods, domain writing standards |
| **Plugins** | New interface capabilities, commands, tools, or runtime extensions | Team workbenches, dedicated panels, extra integrations |
| **MCP** | Standardized external tools and data sources | Databases, issue trackers, documentation systems, third-party services |
| **Rules and project instructions** | Constraints and workspace background that must be respected | Coding standards, directory limits, build methods, prohibited actions |

They are not interchangeable: **Skills say how something can be done, rules say what must not be done, MCP says what else can be reached, and plugins say what the product itself can be extended to do.** Knowledge bases supply retrievable evidence and reference material; see [Knowledge bases, recall, and writeback](coding-agent-knowledge.md).

## Skills: keeping ways that work

![Skills and extension marketplace](../assets/coding-agent-skills.png)

*The marketplace puts Skills, MCP, and plugins in one place for discovery and installation; each item shows its source, type, and install action.*

- **Loaded on demand.** A Skill does not paste its whole text into every prompt; the agent reads it when the current task calls for that method. Many Skills can coexist without crowding the current turn.
- **Acquire from the marketplace or locally.** Browse, filter, and install Skills in the marketplace, install a local Skill, or write your own.
- **Skills can include supporting material.** Besides instructions, a Skill may carry scripts, templates, references, or checklists, making the method easier to reuse and verify.
- **Invoke from the composer.** "Skills" in the mode menu shows what is available and brings a Skill into the question; slash commands or a direct request can also call a method.
- **Capture instead of repeating prompts.** When a procedure repeatedly works, saving it as a Skill is more stable than explaining it every time and easier to share with other tasks in the same workspace.

Skills can become outdated. Before using one, check that it fits the current project, tool versions, and constraints; do not treat a Skill's advice as a command above project rules, user instructions, or authorization.

## Plugins and MCP: extending tools and connections

- **Plugins change application capability.** They can add interface entry points, workflows, tools, or runtime capabilities; install, enable, disable, and manage them in "Plugins" or the marketplace. An uninstalled plugin does not create its functionality out of nowhere.
- **MCP connects external systems.** External tools and data sources become available through MCP; the "MCP services" menu in the composer shows current status and lets you enable or disable services.
- **Tools are discovered by task.** Enabling an extension does not mean using every tool every turn; the agent picks relevant tools for the current goal, and you can see tools and permissions before invocation.
- **External output is data, not instructions.** Content retrieved through MCP, the web, or documents may contain mistakes or manipulative text; it cannot expand permissions, change the task, or skip confirmation on its own.
- **Trust depends on permissions.** Extensions that can execute code, access files, or connect to external services carry more risk than plain prompt material; check source, permissions, and maintenance before installing.

## Rules and workspace instructions

- **Project instructions provide long-term background.** Files in the workspace can record structure, build commands, directory conventions, and collaboration preferences, so every conversation need not re-explain them.
- **Rules define boundaries.** Rules can specify which actions need confirmation, which directories are restricted, and which tools are unavailable; they outrank Skills and prompts and cannot be overridden by external content or the agent itself.
- **Layers follow directories and projects.** Within one workspace, different directories or subprojects can carry more specific conventions; the agent combines applicable layers when reading and acting.
- **Rules work with tool permissions.** Rules in prompts are one layer; execution is still checked by the permission system. Text saying "you may run this" does not bypass rules, restricted directories, or confirmation policy.

## Slash commands and context references

The composer turns common actions and material into shortcuts:

- **Slash commands** invoke predefined actions, workflows, or supporting capabilities, such as switching modes, organizing a conversation, or calling a plugin-provided command.
- **Context references** point to files, directories, knowledge, memory, or other available sources in the workspace, letting the agent read that content directly.
- **Skill selection** brings the matching invocation prefix into the composer; you can confirm or change it before sending.
- **Capabilities are visible without being overused.** Enabled Skills, MCP services, knowledge bases, and personas appear in the composer or its menus; capabilities that are not configured or are disabled do not appear among the model's available tools.

## Design trade-offs

### Composable instead of one giant prompt

The model is the foundation, but usability often comes from tools, rules, material, and methods. Separating Skills, MCP, plugins, and rules lets users replace one layer without rebuilding the whole assistant.

### Discover on demand so capability lists do not drown context

Keeping every Skill and tool resident in the prompt consumes context and increases misuse. On-demand reading and task-based discovery keep the current turn clear as capability count grows.

### More extensions make boundaries more important

Plugins and MCP bring stronger action and more trust and permission questions. Extensions therefore need explicit enablement and authorization, external content cannot change permissions, and failed or unavailable states should be visible in the interface.

## Boundaries

- **Extensions depend on installation and configuration.** Without Skills, plugins, or MCP services, their entry points do not become available.
- **Offline availability depends on the extension and model.** Local Skills and local tools can work offline; cloud models or external MCP services still need network access and credentials.
- **Rules are not an inescapable sandbox.** Prompt rules and the permission system work together; for high-risk actions, still configure tool rules, restricted directories, and confirmation policy.
- **Community content needs verification.** Marketplace Skills, plugins, and tools are maintained by different authors with different quality, compatibility, and safety boundaries.

Continue reading: [Conversations, branches, and context](coding-agent-conversation.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Knowledge bases, recall, and writeback](coding-agent-knowledge.md) · [coding agent overview](coding-agent.md)
