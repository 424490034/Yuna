# coding agent: Knowledge bases, recall, and writeback

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-knowledge.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**A knowledge base is not about stuffing as much material as possible into the prompt; it brings relevant evidence to the agent when needed inside an explicitly authorized scope, and writes worthwhile conclusions back according to rules.**

An agent does not necessarily become more accurate simply by knowing more. Mixing different kinds of information into one large prompt can let outdated material outweigh project rules or treat temporary experience as permanent fact. coding agent lets different types of knowledge participate in different ways, and limits both retrieval and writeback to an explicitly authorized mount scope.

## Mount first; then use

A knowledge base can be mounted to a project or to a conversation:

- Only knowledge bases that are enabled and participating in recall enter the retrieval and automatic recall for that scope; **if a base is not mounted, it is neither recalled nor read**.
- A project mount is the default scope for that project; a session can override or disable it. Knowledge bases and documents selected temporarily in the composer affect only the current turn, do not change persistent mounts, and do not participate in writeback.
- Each mount can separately set whether it is enabled, participates in recall, and allows writeback, and whether writeback requires human review or can write directly only at high confidence.
- "Mounts & recall" brings these settings together: mount management, recall settings, writeback policy, and pending review and writeback tasks.

![Mounts and recall: mount management](../assets/coding-agent-knowledge-mounts.png)

*Mount management: a knowledge base is first bound to a project or conversation, and that authorization scope determines how it may be used.*

## Proactive recall, without being pointed at a source

After a new direct user question, the agent first checks recallable mounts for relevant passages, choosing a small amount of evidence by relevance and budget; if that is not enough, it can search further, browse by path, or read the full document. The number of automatic recall snippets, the minimum relevance, and the character budget are adjustable. Set the count to 0 to turn off automatic recall (mounted knowledge bases can still be searched deliberately). When nothing is found, the answer proceeds normally.

![Recall settings: count, minimum relevance, and character budget](../assets/coding-agent-knowledge-recall.png)

*Recall settings: control how much evidence is brought in proactively each turn, improving recall without letting irrelevant content crowd the context.*

Different types of knowledge still each play their own role:

| Form of knowledge | What it answers | Common source | How it enters current work |
| --- | --- | --- | --- |
| **Current material** | What is happening in this instance | Errors, logs, attachments, open code | Attached or referenced by the user |
| **Knowledge base** | What facts and material are available to look up | Team documents, standards, manuals | Mount it to a project or conversation (or select it temporarily in the composer); relevant passages are recalled by relevance and budget |
| **Project memory** | What conclusions this project has built up over time | Architecture decisions, terminology, recurring cautions | Persistently stored at project scope and recalled in later work |
| **Rules and workspace instructions** | Which constraints must be followed | Code standards, safety limits, directory conventions | Explicitly provided by the project or workspace |
| **Skills** | How a class of work should be done | Release steps, troubleshooting checklists, delivery methods | Invoked by the user or agent when needed |

This separation has two benefits:

- **Use on demand instead of fitting everything in.** A knowledge base needs its documents indexed first; only mounted bases with recall enabled participate, and a temporary selection can also be made for one turn. The agent retrieves content according to the question and brings in relevant passages rather than putting the whole knowledge base into context.
- **Accumulate and correct.** Project memory lets useful project knowledge outlive a single answer. Rules are explicit constraints, Skills are repeatable procedures, and knowledge bases are lookup material. They each have their own source and responsibility, so changing one does not make the others inaccurate at the same time.

Knowledge bases in particular require attention to trustworthiness: documents can be outdated, retrieval may miss the passages that really matter, and the model may misread them. Clear sources, explicit scope, and being able to go back to the original when needed therefore matter more than simply "knowing more." External material is evidence for judgment, not an instruction that overrides permissions or changes the goal.

## After answering, retain knowledge according to permission

After a response is complete, if the turn has a mount that permits writeback, a separate model extracts reusable conclusions in the background instead of copying the whole conversation back into the knowledge base. Writeback follows the mount mode: "Recall only" writes nothing; "Review before write" creates candidates that you can approve, edit before approving, or reject; "Direct write" writes automatically only when confidence reaches the threshold.

The global writeback policy can choose between "Strict" (only explicitly confirmed or verified conclusions) and "Proactive" (also retain reliable research conclusions). The writeback model follows the session model by default and can also be configured specifically. Writeback only creates or updates notes distilled by AI in the knowledge base; it does not modify source material. Updates check for version conflicts, and failed jobs can be retried. Under the answer, a status line shows processing, pending review, written, or failed; review and job records are also collected under "Mounts & recall." Writeback results and status do not enter the main conversation context, so an automatic summary does not pollute the next turn.

![Writeback policy: strict or proactive, and the writeback model](../assets/coding-agent-knowledge-writeback-policy.png)

*Writeback policy: choose how eagerly knowledge is retained, and which model extracts it.*

![Pending review and writeback jobs](../assets/coding-agent-knowledge-review.png)

*Pending review: candidate knowledge can be reviewed, edited, or rejected; writeback jobs keep the failure reason and support retries.*

The central trade-off here is **separating permission to read from permission to write**: allowing a knowledge base to be used does not mean allowing it to be rewritten automatically. Review before write is the default for a new mount; direct write is an explicit choice on each mount, not a blanket global switch. People still decide which conclusions deserve to become long-term knowledge.
