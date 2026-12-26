# coding agent: conversations, branches, and context

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-conversation.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**A coding agent conversation is not a chat log that can only move forward; it is a workspace where you can switch routes, revisit nodes, and manage the context budget.**

The same task may need an explanation first, then a plan, then action; when one approach does not work, the original exploration is still worth keeping. coding agent brings these choices into the interface: modes state what result you want now, branches preserve different routes, and the context indicator shows how much the model can still see.

## Express intent with modes

![coding agent modes and context menu](../assets/coding-agent-modes.png)

*The mode menu in the composer: Agent, Plan, Team, Ask, and other ways of working, together with Skills, MCP, knowledge bases, and other entry points.*

You do not have to rely on the system guessing from one sentence whether you want an explanation, a plan, or a direct file change. The mode button in the composer turns common expectations into explicit choices:

| Mode | Good for | What it emphasizes |
| --- | --- | --- |
| **Ask** | Explaining concepts, comparing options, discussing code | Answers and clarification, without treating direct edits as the default goal |
| **Plan** | Scope is still unclear; you want to see steps first | Clarify approach, dependencies, and acceptance before deciding to implement |
| **Agent** | Most implementation, bug-fix, and investigation tasks | One agent reads the project, edits files, runs commands, and verifies |
| **Agent+** | Existing coding CLI workflows you want to keep using | Hands this turn to a connected coding CLI to execute |
| **Agent Team** | Work needing implementation, testing, and review perspectives together | Divides work by role and organizes collaboration through tasks and delivery review |
| **Debug** | Errors, anomalies, or reproducible problems | Starts from symptoms and reproduction, focusing on root cause and a minimal fix |

A mode is not an irrevocable promise. You can correct direction mid-conversation; if new information changes the nature of the task, reselecting the mode or stating the new constraint is more reliable than letting the agent continue with its old understanding.

The lower part of the menu also gives access to images, Skills, MCP services, knowledge bases, and personas. These decide **what this turn may use**, complementing the mode that decides **what this turn should do**.

## Conversations, branches, and rewind

**Each conversation keeps its own goal, context, and history.** A workspace can hold several conversations at once: one investigating a failing test, one organizing API docs, one trying another implementation. They do not have to share one conversation and interfere with each other.

- **Switch conversations by task.** Changing conversation changes the context boundary; model and agent can also follow the task, without mixing histories from different conversations.
- **Branch from a message node.** The conversation branch tree records how replies and steps led to one another; you can continue from a node along another route, and switch between or compare branches.
- **Return to an earlier node.** Rewind reorganizes the later context of the current conversation so discussion returns to that point; it runs after confirmation and keeps an undo entry.
- **Forking preserves exploration instead of overwriting it.** The new route and the old route can coexist, making it easier to compare which explanation or implementation is worth continuing.
- **Conversation branches are not file snapshots.** Branching and rewinding manage dialogue and context; whether a file changed, is kept, or is restored still belongs to diffs, review, and Git. An old conversation is not a backup of the project's earlier state.

## Keep context sufficient

The model has a finite context window. The interface shows current usage; as it approaches the threshold, history can be compacted automatically so a long conversation does not abruptly break at a critical step.

- **Compaction changes only what the model sees this turn.** Older messages and tool results are replaced by summaries or bounded representations; the original content stays in the conversation record, where you can expand a summary or return to the pre-compaction content for verification.
- **Compaction leaves a visible record.** Divider cards mark removed items, retained originals, or estimated tokens freed, so "why did the model suddenly forget?" has an answer.
- **Not everything belongs in the conversation.** Project rules, workspace files, and retrievable references each have their own way in; Skills and knowledge bases provide methods or evidence on demand rather than pasting everything into the prompt.
- **Control what goes into a turn.** Summarize the key passages of a long log and prefer references and read tools for long files; attaching complete material feels safer but can crowd out the space real reasoning needs.
- **Enable a larger context when needed.** If a model supports a larger window, you can explicitly enable it in model selection; it suits genuinely long tasks and should not replace clear questions and task decomposition.

## Design trade-offs

### State the goal first

Separating explanation, planning, implementation, and debugging in the mode menu confirms the goal before action rather than adding clicks. It keeps read-only questions read-only and gives execution tasks the tools and verification they need.

### Keep the route and the alternatives

Long tasks often take detours. Instead of deleting earlier exploration, keeping branches lets you see what each route tried and why it stopped. Branches make comparison evidence-based and let you restart from an earlier assumption.

### Context is a budget, not a race for more

A bigger context window also brings higher cost and more noise. Automatic compaction, on-demand retrieval, bounded tool results, and clear task boundaries help the model see the most useful information for the current step.

## Recommendations

- **Use Plan when the task is vague.** Confirm scope, dependencies, and acceptance before implementation.
- **Make read-only explicit.** When you only want a cause explained, use Ask or say directly "do not change code yet."
- **State a clear goal before an important fork.** More specific questions make branches easier to compare later.
- **Review the summary after compaction.** If an important constraint was not captured, bring the necessary text back into the current turn.
- **Hand complex work to collaboration.** For multiple roles, long-running commands, or background tasks, continue with [Team, subtasks, and background tasks](coding-agent-collaboration.md).

## Boundaries

- **Rewind is not a time machine.** It does not automatically undo files in the workspace or change state in external systems.
- **A branch does not copy the whole project.** Different branches share one workspace and files; editing a file is still a real global change.
- **A summary may omit details.** Automatic compaction is a trade-off, not a lossless backup; constraints critical to accuracy should be in the currently visible context.
- **A mode is not a permission.** Choosing Ask or Plan is not a technical guarantee against writing; actual limits come from tool permissions, rules, and confirmation policies, covered in [Permissions, rules, and execution boundaries](coding-agent-security.md).

Continue reading: [coding agent overview](coding-agent.md) · [Team, subtasks, and background tasks](coding-agent-collaboration.md) · [Skills, plugins, MCP, and rules](coding-agent-extensions.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Knowledge bases, recall, and writeback](coding-agent-knowledge.md)
