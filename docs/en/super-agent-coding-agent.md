# Super Agent and coding agent: how they work together

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/super-agent-coding-agent.md) · [Super Agent](super-agent.md) · [coding agent](coding-agent.md)

## One-sentence positioning

**Super Agent owns "why it should be done, how far along it is, and who we are waiting for"; coding agent owns "how to get it right in a real workspace."** Linking them does not merge the two entry points; it builds a handoff chain between the two layers with a clear goal, an explicit workspace, visible progress, and verifiable results.

## Draw the responsibilities first

| Concern | Super Agent | coding agent |
| --- | --- | --- |
| **Goal** | Manage requirements, priorities, cross-project progress, and long-term follow-up | Handle a concrete development goal in the current workspace |
| **Context** | Requirement cards, project memory, Bot responsibilities, and ongoing conversation | Real files, project rules, tool results, and the current conversation |
| **Action** | Break down work, choose a Bot, start a development delegation, wait, and follow up | Read, search, edit files, run commands, run tests, and inspect diffs |
| **State** | To do, in progress, waiting for you, completed, and who owns it | Conversation, plan, tool steps, approvals, and background tasks |
| **Result** | Whether there is a deliverable to accept, where it is blocked, and what comes next | Which files changed, what ran, and whether verification passed |
| **Constraint** | Only a Bot with a bound workspace can take development work | Execute within the assigned workspace and permissions, under rules and confirmation policy |

They can share one desktop, model settings, and local workspaces, but do not merge responsibilities: Super Agent does not edit code in place of coding agent, and coding agent does not take on cross-project long-term requirements and scheduling.

## The linkage chain

```mermaid
flowchart LR
    A["Requirement card / project"] --> B["Bot understands and breaks down"]
    B --> C{"Workspace bound?"}
    C -->|"No"| X["Block before dispatch<br/>bind a workspace first"]
    C -->|"Yes"| D["Development delegation<br/>goal · scope · acceptance"]
    D --> E["coding agent conversation<br/>read · edit · verify"]
    E --> F{"Needs a human decision?"}
    F -->|"Yes"| G["Waiting for you"]
    G --> E
    F -->|"No"| H["Changes · tests · diff"]
    H --> I["Result returns to the task"]
    I --> A
```

The chain runs in two directions: Super Agent hands goals and context into the workspace; coding agent sends back real changes, verification results, and blockers. Neither side needs to copy the other's complete records, but both must point to the same delegation.

## How a development delegation is handed over

### 1. First turn the goal into a task that can be accepted

Super Agent turns a sentence into a concrete development goal: what to change, where, what is out of scope, and what counts as done. Requirement cards and projects hold long-term background; a specific delegation holds the deliverable for this round.

Not every conversation should trigger coding agent. Looking up information, organizing material, writing a message, or discussing an approach can stay in Super Agent. Only work that must act on a real code workspace and should produce a verifiable result is worth a development delegation.

### 2. A workspace binding is a precondition for delegation

- **Bind first, then dispatch.** A Bot may bind one or more local workspaces; a Bot without a bound workspace cannot take development work. Dispatch is blocked before it begins rather than letting coding agent guess a project path.
- **Every workspace must exist and be valid.** Before dispatch, confirm the target directory still exists; a broken binding must be fixed and must not silently fall back to some default directory.
- **A binding is also protection.** A workspace bound to a Bot is protected from deletion or closing until the binding is removed, so long-running work does not suddenly lose its working directory.
- **A binding is not exclusive ownership.** Several Bots can use the same workspace; the system does not automatically eliminate concurrent write conflicts. When developing in parallel in one workspace, divide file scopes or arrange work serially.

### 3. A delegation must carry the handoff information

A clear development delegation should state at least five things:

| Handoff item | What to state | Why |
| --- | --- | --- |
| **Goal** | The specific result to implement, fix, or investigate | Prevent a vague direction from making the executor guess |
| **Workspace and scope** | Which bound workspace to use; which directories, modules, or files are in scope and which should not be touched | Keep actions inside authorized bounds |
| **Necessary context** | Related requirements, user feedback, project conventions, reproduction details, and known constraints | Save coding agent from asking for the background all over again |
| **Acceptance** | Expected behavior, tests or checks to run, and how completion is proven | Turn "done" into a checkable result |
| **What to return** | Change summary, verification results, open issues, and decisions for a human | Let Super Agent update the task and plan the next step |

Handoff context is not better when longer. Carry only background relevant to the current goal, and keep full files and tool history in the coding agent conversation in the workspace, so the two sides' states are less likely to drift apart.

### 4. Execution happens in a dedicated coding agent conversation

A development delegation corresponds to a coding agent conversation in the target workspace. Reading files, editing code, running commands, testing, and reviewing diffs all happen in that conversation, not as prose written by Super Agent.

- **Progress is inspectable.** In coding agent you can see the concrete steps, tool calls, and diffs; Super Agent keeps the requirement-level task record and result summary.
- **The window is a place to observe and take over.** Even if no coding agent window is open, Super Agent can start a delegation; the system opens or reuses a window as needed so you can inspect and intervene.
- **Execution capability is not rebuilt.** If the work itself still needs multiple roles, coding agent uses its agent teams internally; Super Agent keeps tracking requirements and delivery instead of building a second coding team.
- **Failure does not become silent success.** A created conversation only means the delegation was sent; only a real reply, tool activity, pending item, or workspace change shows the work is advancing. A delegation that cannot start, has an invalid directory, or never responds should explicitly fail or be retried, not pass off an idle conversation as completion.

### 5. Waiting, stepping in, and returning

- **"Waiting for you" is part of the handoff.** When coding agent needs approval, more information, or a choice, the task stops for a person; Super Agent neither approves on their behalf nor assumes consent because a window was closed.
- **The window may close, but the task must end in a clear state.** The coding agent window is an execution and inspection surface, not the task state itself; do not use closing a window in place of stopping or cancelling. To end a delegation, explicitly abort it in the task or corresponding conversation and converge the Super Agent task to an explicit final state, instead of showing complete while work is still running.
- **Only verified work returns as deliverable.** A result should at least say what changed, what checks ran, what passed, and what did not. Failed tests, incomplete edits, or remaining blockers keep the work unfinished and state what remains.
- **Results return to the task; evidence stays in the workspace.** Super Agent's requirement card and task record update conclusions and next steps; real changes, command output, and diffs remain in the coding agent conversation and workspace, where you can follow up or rework.
- **Rework can continue.** If the result misses acceptance, prefer continuing in the same workspace conversation with feedback, preserving files already read and edits already made; when another route is needed, start a new conversation and explain why.

## How permissions and configuration link

### Two layers of authorization, both required

Linking is not a shortcut around permissions. It has two independent checks:

1. **Super Agent's delegation boundary.** A Bot can only hand development work to the workspaces it has bound; an unbound target is blocked before dispatch.
2. **coding agent's execution boundary.** Inside an authorized workspace, tool permission rules, restricted directories, approval policy, and cost budgets still apply; a delegation from Super Agent does not gain extra permissions.
- **Pause and stop have different scopes.** Clicking pause in the coding agent interface does not freeze development delegations from Super Agent; Super Agent tasks follow their own task flow. To stop a delegation, explicitly abort it in the corresponding task or execution conversation.

So a Bot being able to take work on a project does not mean it may run anything in that project; and being able to edit a file in coding agent does not mean Super Agent may read the whole computer. Rules, approvals, and budgets still take effect when actions actually happen.

### Share configuration without duplication or overwriting

- **Direct model import affects only Super Agent.** Super Agent can import configured model services from coding agent to avoid filling them in again; this direct import path only adds or reuses model entries on the Super Agent side and does not change coding agent's model or provider configuration.
- **Through a local model gateway, Super Agent stores no upstream keys.** This path creates, reuses, or starts a local model gateway in the application and records Super Agent's connection association; it reuses existing model configuration without overwriting existing model services or providers.
- **Workspace rules and Skills take effect on the executing side.** coding agent reads project rules, Skills, and tool configuration in the conversation; Super Agent's Bot responsibilities, requirements, and long-term memory stay on the Super Agent side and are passed selectively as delegation context.
- **Ordinary conversations do not link automatically.** Only an explicitly established development delegation connects the two sides; coding agent conversations with no delegation are not automatically treated as Super Agent tasks, and private Super Agent conversations are not automatically exposed to every workspace.

## Why it is designed this way

### Separate responsibilities so results stay clear

If Super Agent drove code work directly, requirements, execution, and verification would blur together; if coding agent owned long-term tracking, every project would become an isolated conversation. Separating "what to do and how far along it is" from "how to get it right in code" lets each entry point be complete on its own and lets the handoff check whether work is really done.

### The workspace is the shared source of truth

Requirement discussions can be abstract, but code results must be concrete. Binding a workspace lands the delegation on a real directory; changes go back to files, verification goes back to commands and diffs, and state is not built from hearsay but can be reviewed.

### Explicit handoff, least authorization

Only dispatched tasks, bound workspaces, and granted actions enter the linked scope. Settling boundaries at handoff is more reliable than trying to enforce them mid-execution with prompt wording alone.

### Visible process builds the confidence to delegate

The danger in long work is not just failure, but not knowing whether it really started, whether it is stuck on approval, or whether "a conversation was created" is being counted as "completed." Show delegation state, wait reasons, verification results, and real changes separately so a person can step in at key points instead of watching the whole flow.

## Recommendations

- **Use coding agent directly for small changes in one project.** Do not introduce requirement cards and Bots just for a simple task.
- **Use Super Agent when ongoing follow-up or cross-project coordination is needed.** Let it own cadence and requirements while handing actual coding to a bound workspace.
- **State scope and acceptance in a delegation.** Especially when several Bots share one workspace, agree first on which files and directories not to touch.
- **Read the context when something is "waiting for you."** Approvals and extra information both shape what coding agent does next.
- **Acceptance looks at results, not status words.** Whether a requirement is done should rest on diffs, tests, and actual behavior.

## Boundaries

- **Parallel tasks can conflict.** The system does not automatically merge edits several Bots make to the same file; a person needs to set task boundaries or step in on conflict.
- **A status is not a guarantee of success.** Task records and boards only record the process; results still need verification and review.
- **External dependencies can break the chain.** Moving a workspace, losing permission, an unavailable model, or a long-unhandled approval can all leave work waiting or failed.
- **Not every kind of work suits delegation.** Tasks with vague goals, no checkable result, or no code involvement are often faster left in conversation.

Continue reading: [Super Agent: keeping assistants working](super-agent.md) · [coding agent: Completing engineering tasks in your workspace](coding-agent.md) · [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Design Overview](design.md)
