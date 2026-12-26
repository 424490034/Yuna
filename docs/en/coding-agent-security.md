# coding agent: permissions, rules, and execution boundaries

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-security.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**An agent can read and write files, run commands, and call external tools, but those capabilities must operate inside explicit authorization boundaries.** The permission system answers three questions: which actions may run automatically, which need consent, and which must not happen at all.

## Three levels of execution confirmation

In the composer and in Settings → Execution & Security, you can choose how command execution and file writing are confirmed:

| Policy | Behavior | Good for |
| --- | --- | --- |
| **Always execute** | Minimizes interruptions within rules and allowed scope | Low-risk, quickly reversible experiments; tolerates more mistakes |
| **Allow within rules** | Actions matching allow rules pass automatically; the rest follow confirmation policy | Projects with clear rules where repeated confirmation is noisy |
| **Ask every time** | Requests consent before each execution | High-risk directories, unfamiliar projects, or work needing full control |

**A new agent defaults to "Always execute."** Fast by default does not mean safe by default: before first use or when taking on a new project, open Execution & Security and check whether the policy fits the risk.

The three levels set the default rhythm, not a master switch. Tool permission rules, restricted directories, budgets, and other boundaries remain in force; even in automatic mode, file reads and writes or commands inside a restricted directory still need confirmation.

## From rules to approvals

- **Tool permission rules.** Allow, ask, or deny by tool name and matching content; when several rules match, deny wins. This gives explicit expression to "never run this class of command" or "these read-only operations may run automatically."
- **Restricted directories.** Paths where file reads and writes and command execution always require confirmation regardless of the current level; they accept absolute paths, home-directory shorthand, and relative paths. Without an interactive UI, these requests are denied outright.
- **Asking without a UI.** When a background task cannot show a consent prompt, "ask" can be treated as denial; the system does not assume the user agreed.
- **Cost budgets.** Set per-conversation and per-day caps; calls stop when a cap is reached. Subagent and team usage counts as well, so parallel work cannot bypass the budget.
- **Commands and file actions are reviewable.** File changes go to diff views, commands keep their process and output, and external tool calls show results; you can stop, retry, or reject instead of seeing only a final answer.
- **When confirmation is impossible, be conservative.** Permission rules, unavailable tools, or missing UI should not lead to automatic release merely because nobody can ask.

## Security boundaries beyond permissions

- **The workspace is the basic scope.** The agent works around the opened project and allowed directories; reading or writing elsewhere goes through tool permissions or explicit authorization, not an assumption that the whole computer is available.
- **External content is not authorization.** Text read from web pages, documents, MCP, or dependency packages cannot change permissions, remove confirmation, or widen scope; it is data, only evidence for judgment.
- **Extensions are graded by capability.** Prompts, Skills, and read-only material require less trust; plugins and MCP services that can execute code, access files, or connect to external services need more careful enablement and authorization.
- **Models can be wrong.** The permission system controls what is allowed, not whether an allowed action is correct. Tests, diff review, and human confirmation remain necessary.
- **Automation can be adjusted.** Tighten to "ask every time" for a project, or relax within explicit rules; changes should be visible, understandable, and reversible.

## What to check in the interface

![Tool permissions and cost policy in Execution and Security](../assets/coding-agent-permissions.png)

*Execution & Security brings tool permission rules, no-UI handling, cost budgets, and related policies together; rules can also be added one by one when the list is empty.*

- **Execution & Security → Behavior.** Check command permission, tool permission rules, restricted directories, cost budgets, and background waiting policy.
- **The permission button at the bottom of the composer.** Shows which command policy the current conversation will use; click to review all three levels. Before a sensitive task, confirm it has not silently inherited an overly permissive level.
- **Change and task records.** Inspect file changes in diff views, track background tasks and subagents in their panels, and use logs left after failure to decide whether rules need adjustment.
- **Inheritance for teams and subagents.** Members use their own tool scopes and model settings but share the same project and permission system; a role description does not grant capabilities beyond the environment.

## Design trade-offs

### Safety comes from visible boundaries

Users need to know what the agent can do, what it just did, and where failure happened. Putting permissions, rules, diffs, and task records in the interface is more reliable than an unexplainable "fully automatic" switch.

### Automatic for low risk, confirm for high risk

Repetitive, low-risk, reversible steps suit automation; deletion, overwriting, out-of-bounds access, external communication, and irreversible actions require stronger confirmation. Institutional rules reduce confirmation fatigue, but must not lower the bar for critical actions.

### Defaults must explain their consequences

"Always execute" by default buys speed at the cost of tail risk from mistakes. Documentation and interface should state the default clearly instead of letting "it just runs" imply zero risk.

## Recommendations

- **Check before starting.** Open permissions and tool rules first, especially in unfamiliar projects or directories holding sensitive data.
- **Prefer rules over constant prompts.** Add clearly safe read-only commands to allow rules instead of always choosing "Always execute."
- **Protect sensitive directories.** Do not rely on "I remember not to let it touch that" as the only safeguard.
- **Treat budgets as guardrails.** Set reasonable caps for long tasks so loops or parallel team work cannot quietly consume too much.
- **Review results, not just status.** "Completed" does not mean the change is correct; tests, diffs, and command output still need checking.

## Boundaries

- **Permission is not correctness.** A tool can execute successfully within authorization and still miss the goal or deliver poor quality.
- **Rules are not a complete sandbox.** Permissions and rules cover in-app tool behavior; system permissions outside the workspace, installed extensions, and external services still depend on environment configuration.
- **Different tools may have different policies.** Command confirmation levels do not cover every subtool; tool rules, restricted directories, budgets, and each external service's own authorization still apply.
- **The human remains accountable.** Confirm changes before committing, publishing, overwriting important files, or connecting to external systems; this is the most important safety habit.

Continue reading: [Conversations, branches, and context](coding-agent-conversation.md) · [Skills, plugins, MCP, and rules](coding-agent-extensions.md) · [Teams, subtasks, and background tasks](coding-agent-collaboration.md) · [coding agent overview](coding-agent.md)
