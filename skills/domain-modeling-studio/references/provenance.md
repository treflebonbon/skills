# Provenance: `origin` and evidence

One rule governs every node and edge: `origin: code` only when a source line you read executes or declares what the record says, and that line is its evidence. Anything you deduce, merge or synthesize is `inference` with no evidence. `agreement` is a human business decision; `proposal` is an unverified change. Moving a node never changes its provenance. A record that needs no evidence (`inference`) may have an empty `evidence` array.

| Record | `origin` | Evidence |
| --- | --- | --- |
| Command whose call site you read, even when the callee has no body here (a `declare`-only function) | `code` | The call-site line; record the missing body in `unresolved` |
| Command that is an executed state-changing statement with no call (`order.paid -= amount`) | `code` | That line |
| Business decision node (`POLICY`): a rule or branch the code executes (a `catchTag` arm that routes a failure to a business result, or an `if` that encodes a business rule) | `code` when a source line executes it; otherwise `inference` | The executing line |
| Business event or outcome the code never emits or records (a type declaration, a returned literal or a returned variable alone does not count; a returned variable is a returned value, not an emitted event) | `inference`; kind `PROCESS`, not `EVENT` | None. Reserve `EVENT` for an event the code emits or records |
| Business-flow edge | `code` only if a source line dispatches it and both endpoints are `code`; otherwise `inference` | The dispatching line, or none |
| Scanner node or edge (architecture) | `inference` | The scanner's lines. A human confirming it against source upgrades it to `code` |
| Executed operator node: `STAGE`, `FAILURE_HANDLER`, `RECOVERY` | `code` | The operator's line |
| `BYPASS` that is an executed non-recovering arm (`other => Err(other)`), reachable or not | `code` | The arm's line. Note unreachability in `unresolved`, add no scenario, hold any candidate |
| `BYPASS` with no dispatching line (an unmatched `catchTag`) | `inference` | None |
| `OUTSIDE_TYPED_ERROR` (`panic`, `expect`, `throw`, or a `catch` in code with no typed-error channel) | `code` | The line that panics or throws; for a `catch`, the `catch` line and the lines of its block, with a swallowed failure said in the label. The node is a path end unless execution continues after it (a swallowed `catch` followed by `notify()`): then draw an edge from it to the next statement, `code` with that statement's line |
| Guard `if` in code with no typed-error channel that continues on the success side | `STAGE`, `code` | The `if` line. Its throwing branch is `OUTSIDE_TYPED_ERROR` |
| `TERMINATION` restating an executed `return` or `Err(...)` | `code` | That line |
| `TERMINATION` that only marks the end of a modeled path, a function exit with no `return`/`Err` on its exit line (a tail expression, such as an arrow function's expression body flowing into a `pipe`, is not a `return` line), or the target of a `?` | `inference` | None |
| Success-return `STAGE` | `code` only when its own executed `return`/`Ok(...)` line exists | That line. Otherwise (callee without a body, an `Ok` that is another node's outcome such as a recovery arm's `Ok(0)`, or several arms) `inference` with none |
| Edge dispatched by a source line with both endpoints `code` (successive `yield*` in one body; a failing stage into a `catchTag` `RECOVERY`; an `if`, `try` or plain sequence joining two statements, including an implicit `else` or fall-through; a call line into a modeled callee's first stage) | `code` | The later statement's line; for a branch, the first statement of an explicit branch and the `if` line for an implicit `else`; for a call, the call line |
| Edge into or out of an `inference` node, or one that follows only from combinator semantics (success skipping a `RECOVERY` node) | `inference` | None |
| `TERMINATION` after a `RECOVERY` or `FAILURE_HANDLER`, or after a call stage that stands in for a callee's success return | `inference`, unless the termination restates an executed `return`/`Err(...)` line: that line takes precedence and makes it `code` | None, or that line |
| Edge crossing a function boundary into the caller's handler (a `TERMINATION` or `BYPASS` into `.expect`) | `inference` | None, unless one line is named as the dispatcher. A `TERMINATION` may have such an outgoing edge; a `BYPASS` goes to the handler directly, with no `TERMINATION` before it |
| Edge out of a node that joins several `Ok` outcomes (a trunk) | `inference` | None. The incoming edges are `inference` too, because the join node is |
| `?` early-return edge | `inference` | None. It starts at the node that produced the `Err` (a callee's `map_err` handler, or the caller's call stage when the callee is not modeled). Put the `?` line in the edge's label text, never in an evidence array |
| Boundary of a function-level verification candidate or test (`FUNCTION`) | `code` once its source is read; `inference` for a test that observes nothing | The source read |

A recovery that rejoins the success trunk is the same business outcome, so it shares the trunk's `TERMINATION`; a recovery that produces a distinct business result (a backorder, not a paid order) gets its own. A business flow may start at the first executed statement when no call site exists, with no entry `COMMAND`. An `unresolved` entry, not a changed `origin`, is how a gap in evidence is recorded. When the modeled caller's own callers are outside the repository, stop modeling at the direct caller and record that in `unresolved`.
