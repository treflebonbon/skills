# Model contract (schemaVersion 5)

The JSON document is the editable model, not raw React Flow props. The UI projects whitelisted fields into the graph: supplied HTML, styles and callbacks never execute. See `tests/fixture.mjs` for a minimal fictional example and `src/model.mjs` for the executable validator.

```json
{
  "schemaVersion": 5,
  "sessionId": "project-flow-unique-session",
  "revision": "r1",
  "basedOn": null,
  "title": "業務フローのレビュー",
  "repository": {
    "name": "owner/repo",
    "revision": "0000000000000000000000000000000000000000"
  },
  "scope": "検証対象の開始点と終了点",
  "needsReview": false,
  "models": {
    "current": { "nodes": [], "edges": [] },
    "proposed": { "nodes": [], "edges": [] }
  },
  "comments": [],
  "retired": [],
  "glossary": [],
  "scenarios": [],
  "changes": [],
  "unresolved": [],
  "rules": [],
  "existingTests": [],
  "verificationCandidates": [],
  "userStories": []
}
```

A schemaVersion 2 document omits the three verification arrays and still opens; it reads as having no verification records. A schemaVersion 3 document opens as one without the schemaVersion 4 fields (scenario `rules`, candidate `method`/`property`/`plan`, existing test `method`, result `seed`/`counterexample`/`scope`); a schemaVersion 2 or 3 document carrying any of them is rejected as needing schemaVersion 4, and an older template rejects a schemaVersion 4 document, so no field round-trips undisplayed. A schemaVersion 5 document additionally requires the top-level array `userStories` (may be empty); a schemaVersion 2–4 document carrying `userStories`, an existing test with empty `rules`, or a `DELETE` candidate without `rule` is rejected as needing schemaVersion 5 (or, for the last two, as failing the schemaVersion 4 checks), and an older template rejects a schemaVersion 5 document. Schema 5 still accepts every schemaVersion 4 field. IDs (`sessionId`, `revision`, nodes, edges, comments, scenarios, changes, rules, existing tests, verification candidates) start with an ASCII letter/digit, followed by up to 99 letters/digits/underscores/hyphens. Node and edge IDs share a namespace per model. Reuse IDs across current/proposed for the same concept. Names are Japanese business vocabulary, except that a glossary term written in Latin script is used verbatim in labels; IDs are opaque identity. A first agent-made revision sets `needsReview` to `false` once you have checked all five deliverables against the model. It may carry empty `rules`, `existingTests` and `verificationCandidates`, and an `inference` record may have empty `evidence`. A generated ID (such as the scanner's hash) may be renamed to a readable one before the first revision, if every edge, `drillInto` and other reference is updated with it.

Identifiers: nodes and edges share one namespace per model (`current` and `proposed` each have their own). Rules, existing tests, verification candidates and user stories share one namespace. Comments have their own.

Evidence: `{ "path": "src/orders.ts", "symbol": "confirmOrder", "revision": "0000000000000000000000000000000000000000", "line": 42 }`. Repository and evidence revisions must be complete 40- or 64-character hexadecimal Git commit IDs (case-insensitive), never branch names, `HEAD`, or abbreviations. The all-zero examples are fictional: replace them with inspected commit IDs. `line` is optional; use an exact line only after inspection. Paths are repository-relative. `symbol` is required: for a file without symbols (README, configuration), use its heading or a short title. `repository.name` is `owner/repo` from the remote; without a remote, use the basename of the repository root directory. A reference establishes only what was inspected at that version, not a guarantee that a changed proposal is implemented.

Node:

```json
{
  "id": "request",
  "position": { "x": 40, "y": 80 },
  "width": 200,
  "height": 100,
  "data": {
    "label": "依頼を発行する",
    "kind": "COMMAND",
    "origin": "inference",
    "evidence": []
  }
}
```

`kind`: business flow — `COMMAND`, `EVENT`, `POLICY`, `READ_MODEL`, `AGGREGATE`, `ACTOR`, `PROCESS`; architecture layer — `MODULE`, `EXTERNAL`; function-flow layer — `STAGE`, `FAILURE_HANDLER`, `RECOVERY`, `BYPASS`, `TERMINATION`, `OUTSIDE_TYPED_ERROR` (ROP semantics: see [rop-semantics.md](rop-semantics.md)). All three layers share the same `nodes`/`edges` arrays per view; `kind` alone determines which layer a node belongs to. Do not infer kinds from keyword matching. Width ≥100, height ≥60; finite coordinates. Place a small flow left-to-right and separate exception paths vertically. Give each layer its own horizontal band when they share a view (for example business flow at y=0, function flow from y=340, architecture from y=800), since the scanner's coordinates start at 0 per layer.

`drillInto` (optional, on nodes only): an architecture node's `drillInto` names a node ID inside its function-flow layer; a function-flow node's `drillInto` names the business-flow node ID it implements or affects. The target must exist in the same view and belong to the expected layer. Business-flow nodes do not carry `drillInto`. Not every node needs one.

`origin`: `code` (inspected implementation, requires evidence), `inference` (AI deduction), `agreement` (human business decision), `proposal` (unverified change); the per-record rules are in [provenance](provenance.md). Editing business content sets `proposal` and `needsReview`; moving a node does not change its provenance. Preserve original references as context, not evidence for new semantics. This discipline, and the ID rules above, apply identically across all three layers.

Edge: `{ "id": "e1", "source": "request", "target": "accepted", "label": "期限内", "data": { "origin": "inference", "evidence": [] } }`. Both endpoints must exist. Record evidence on relationships as well as nodes.

Comment: `{ "id": "c1", "target": { "view": "proposed", "id": "request" }, "text": "再発行時は旧依頼が失効する" }`. `view` is `current`, `proposed`, `verification` (a rule, existing test or verification candidate ID), or `whole`; `whole` omits `id`. Preserve the view on comments even when both models share a node ID.

Retired record: `{ "view": "proposed", "entity": "node", "item": <complete removed node> }`; use `entity: "edge"` for edges, and `view: "verification"` with `entity` `rule`, `existingTest` or `verificationCandidate` for a removed verification record. Keep associated comments. Retire only what a revision already handed to the human contained; a first revision's `proposed` simply omits what the change removes. Restoring through Undo restores the document snapshot.

Glossary entry: `{ "term": "依頼", "definition": "業務上の意味", "status": "draft", "evidence": [] }`. `confirmed` means the vocabulary has been agreed or comes from the existing authoritative glossary; it does not mean proposed behavior already exists in code.

Scenario: `{ "id": "expiry", "title": "満了した依頼を拒否する", "model": "current", "status": "draft", "given": ["依頼が満了した"], "when": "受諾する", "then": ["拒否される"], "evidence": [] }`. `model` is current/proposed, status is confirmed/draft; confirmed requires evidence. `confirmed` means the scenario is grounded in inspected source (it needs evidence) — it is not human agreement and not an executed passing test; set it only with that evidence, otherwise leave `draft`; a type declaration alone is not that evidence, and a value taken from a stub grounds a scenario only for that stub: state it in the `given`, and keep `draft` when the behavior depends on the real implementation. A scenario whose `given` is a stub's output is `draft` by default, with the stub named in `given`; a same-repository callee that decides the `given` counts as a stub only when it is placeholder behavior (it returns fixed values or is `declare`-only); a real implementation that branches on its input and whose body you read is not a stub, and its lines are the evidence. Standard-library behavior you did not read in source does not ground `confirmed`. In prose, call it 根拠付き, as the page does, and do not use 確認済み. Use concrete boundaries and known exceptions. Mark unknowns explicitly; never synthesize an imaginary failure event. Optional `rules` (schemaVersion 4) lists the rule IDs the scenario is a representative example of: a `current` scenario names current rules only, a `proposed` scenario current or proposed ones. `scenarios.feature` writes `# 業務ルール: <id>` above each such scenario, and `verification.md` and the **検証** tab list it under each rule.

Change candidate: `{ "id": "clarify-expiry", "title": "期限の案内を改善する", "reason": "合意した変更理由と検討事項", "status": "proposed", "evidence": [] }`. `status` is proposed/agreed. Evidence lists affected source locations. Changes are not implemented by the modeling skill.

## 業務フローの補助図

`models.current` と `models.proposed` ごとに、既存の業務要素・関係の `data` に次の任意項目を追加できる。追加した内容もその要素や関係の `origin` と `evidence` で裏付ける。画面座標や JSON の並び順から順序を補わない。項目を指定した図だけが業務フローの上に表示される。図の項目を選ぶとレビュー対象が切り替わる。

| 図 | 指定先と例 | 読み方と検査 |
| --- | --- | --- |
| 工程図 | `PROCESS` の `data.processStep` に `{"order":1,"actor":"申請者","input":"原票","output":"申請書"}` | `data.label` が作業名。各工程の入力は直前の出力と同じ成果物名にする |
| シーケンス図 | 業務要素間の辺の `data.messageOrder` に `1` | 異なる送信元と宛先を `source` と `target`、メッセージを空でない `label` に書く。応答は別の辺にする |
| イベントモデリング | `COMMAND`、`EVENT`、`READ_MODEL` の `data.eventStage` に同じ正の整数を指定 | 段階ごとに操作、イベント、参照モデルをそれぞれ 1 件以上指定する。段階番号の昇順で示す |

同じ段階の中で、各操作からその操作で起きるイベントへ、各イベントから更新する参照モデルへ有向辺を引く。各操作と各イベントには接続先が 1 件以上必要になる。同じ組み合わせの辺の重複や、どの操作からも辿れないイベントや参照モデルは認めない。操作、操作ごとのイベント、イベントごとの参照先はそれぞれ ID 順に表示する。表示順から発生順や排他条件は判断できない。

操作からイベントへの辺と、イベントから参照モデルへの辺では、両端に指定した `eventStage` が異なると入力エラーになる。その他の段階間の辺は業務フローで扱い、イベントモデリング図には表示しない。

[orderedExample({ multipleCommands: true })](../tests/fixture.mjs) は「申請を受け付ける」と「申請を取り下げる」を段階 1 に並べる。複数の操作から同じイベントが起きる場合は、各操作から同じイベント ID に接続する。各操作の下にそのイベントを「共有」と ID 付きで表示し、段階のイベント数には 1 件として数える。

例えば [orderedExample({ multipleReads: true })](../tests/fixture.mjs) は「申請を受理した」から「申請一覧」と「日別の受付件数」へ分岐する。操作ごとにイベントは 1 回だけ表示し、参照先ごとに関係と参照モデルを選択できる。

[orderedExample({ branch: true })](../tests/fixture.mjs) は「申請を受け付ける」から「申請を受理した」と「受付通知を送信した」へ分岐する。前者は「申請一覧」、後者は「通知履歴」に反映する。複数のイベントが同じ参照モデルを更新する場合は同じ ID を接続先に使う。各枝に「共有」と ID が表示され、どの枝からも同じ要素を選択できる。`multipleCommands`、`branch`、`multipleReads` は入力例の生成時に併用できる。

工程順とメッセージ順は、それぞれ 1 からの連番にする。段階間の因果や返信は自動で作らない。順序の変更や段階の追加・削除で複数の項目が変わる場合は、整合する形でモデルをまとめて更新する。Studio の削除操作は番号や接続を振り直さない。途中の工程やメッセージ、必須の接続を削除すると検証が拒否し、状態は変わらず画面にエラーを表示する。削除する前に JSON 上で、残る項目の工程順・メッセージ順を 1 からの連番に直し、削除する項目への接続を整理してから更新する。Studio には並べ替えや接続の編集操作がない。入力例は [orderedExample](../tests/fixture.mjs) を参照する。

## Verification (schemaVersion 4 and 5)

A rule comes from code, documentation or a human agreement, never from a test alone. Link each existing test to the rules whose behavior its assertions actually check. Link a test to a rule only when one of its assertions observes the branch or value that decides that rule, such as the rejection above the limit. An assertion that does not distinguish the branch (a bare `toThrow()`, or a success-only check) links to no rule unless exactly one rule could produce its outcome. A test whose assertions match no current rule keeps `rules` empty (schemaVersion 5).

User story (schemaVersion 5): `{ "id": "no-double-accept", "title": "二重受諾を防ぐ", "actor": "受注担当者", "want": "受諾済みの依頼を再受諾させない", "benefit": "二重に請求しない", "model": "current", "rules": ["accept-once"], "origin": "inference", "evidence": [] }`. `rules` holds at least one rule ID, all of the same `model` as the story. `origin`/`evidence` follow the usual provenance rule. A story shares the verification ID namespace and the comment target `view: "verification"`. Removing a story requires a `retired` record (`entity: "userStory"`, with `title`); a silently missing story, a lowered schemaVersion, or a retired ID reused for a different kind of record is held as a conflict. Retiring a rule a story still points at is rejected: update the story in the same revision. `verification.md` and the **検証** tab list each story.

In schemaVersion 5 an existing test may have empty `rules` (a test that keeps no rule); a `DELETE` candidate for such tests only may omit `rule`, and its `reason` must state why no rule keeps them. In schemaVersion 3 and 4, empty `rules` and a `rule`-less `DELETE` stay rejected. Orphans and suspected duplicates are derived, never stored: `verification.md` notes each test with empty `rules` as 孤立, and tests that share a rule, a boundary kind and a decided method as 重複の疑い (a different boundary or method, or an undecided method, is no suspicion). Neither note blocks a `MERGE` or `DELETE`.

Rule, existing test and verification candidate IDs share one namespace. A record's `origin` says where a claim comes from; a verification result says what actually happened to a test or formal model. Keep the two separate.

Rule: `{ "id": "accept-once", "kind": "INVARIANT", "statement": "受諾済みの依頼は再受諾できない", "model": "current", "origin": "code", "evidence": [], "targets": ["accept"] }`. `kind` is `RULE`, `INVARIANT` or `TRANSITION`. `targets` lists at least one node or edge ID of the same view, live or retired, in any layer (business-flow, architecture or function-flow). Default to business-flow nodes for a business rule and to function-flow nodes for a rule internal to one function's control flow; a `TRANSITION` targets the edge that carries the transition, an `INVARIANT` or `RULE` the node it governs.

Existing test: `{ "id": "accept-once-test", "title": "再受諾を拒否するテスト", "evidence": [<test location>], "rules": ["accept-once"], "boundary": { "kind": "DOMAIN", "origin": "code", "evidence": [] }, "result": { "status": "READ" } }`. `evidence` holds at least one test location. A test that observes no rule (for example an assertion on a constant) has empty `rules` and a `FUNCTION` boundary with `origin: inference`; with no history to judge it by, propose `HOLD` rather than `DELETE`, and record the test in `unresolved`. `rules` names current rules only; a proposed rule has candidates, never existing tests. Boundary `kind` is `DOMAIN`, `PORT_CONTRACT`, `ADAPTER_INTEGRATION`, `SLICE` or `FUNCTION`; anything but `origin: code` displays as an unconfirmed structure. Result `status` is `READ`, `NOT_RUN`, `PASSED`, `FAILED`, `SKIPPED`, `MODEL_NO_COUNTEREXAMPLE` or `MODEL_COUNTEREXAMPLE`; every status except `READ` and `NOT_RUN` requires `command`, a full commit `revision`, and `source` (who ran it, e.g. a user-approved session run or CI). An actual run may also record a nonempty `scope`: the range it actually explored, displayed as 実際に探索した範囲 apart from a plan's intended `scope`.

Verification candidate: `{ "id": "accept-race", "title": "同時受諾の二重成功を検出する", "decision": "ADD", "rule": "accept-once", "tests": [], "error": "検出したい誤り", "boundary": { "kind": "ADAPTER_INTEGRATION", "origin": "inference", "evidence": [] }, "reason": "既存テストでは足りない理由", "evidence": [] }`. `decision` is `ADD`, `KEEP`, `MERGE`, `DELETE`, `HOLD` or `DECLINE`. Every decision but `HOLD` and `DECLINE` requires `error`, `rule`, `boundary`, `reason`, and at least one `evidence` reference supporting the reason (when no test exists, cite the symbol under test and state the absence in `reason`); a `HOLD` may omit them. A `DECLINE` (不採用) records a method considered and found unnecessary: it requires `method`, an existing `rule` and `reason`, while `evidence` stays an array that may be empty; it needs no `error`, `boundary`, `plan` or `property`. Only methods actually considered are declined; a method with no record has not been considered. `KEEP`, `MERGE` and `DELETE` list the affected existing tests, and each of those tests must keep the candidate's rule, and a `HOLD` that lists `tests` is checked the same way. A `HOLD` for an unreachable arm sets `rule` and leaves `tests` empty. A `HOLD` with neither `rule` nor `tests` is listed under 未分類; name the rule or node it concerns in its `reason`. For a test that keeps no rule, omit `rule` and list the test: `{ "id": "hold-constant-test", "title": "定数だけを検査するテストの扱い", "decision": "HOLD", "tests": ["constant-test"], "reason": "履歴がなく、削除の根拠を示せない", "evidence": [] }`.

Verification method (schemaVersion 4): a candidate or existing test may carry `method`: `PROPERTY` (property-based testing), `MBT` (model-based testing), `QUINT`, `ALLOY` or `MUTATION` (mutation testing); any other value is rejected, including TIA, which is not a method (see below). A candidate without `method` is a proposal whose method is undecided. A `PROPERTY` candidate requires `property`, even under `HOLD` (not under `DECLINE`); only a `PROPERTY` candidate carries `property`. `property`: `{ "statement": "入力が変わっても成り立つ性質", "preconditions": ["事前条件"], "inputs": ["入力ごとの生成範囲"], "observation": "観測する結果", "origin": "inference", "evidence": [] }`, natural business language rather than generator code. `preconditions` and `inputs` hold at least one nonempty string; `origin`/`evidence` follow the usual provenance rule. Only `origin: agreement` displays as 合意済みの性質; `code`, `inference` and `proposal` display as 未合意の性質 and also appear under 未確認事項. An existing test keeps only `method`; the property itself lives on candidates. A result may record nonempty `seed` and `counterexample` (the shrunk counterexample) for an actual run only, never with `READ` or `NOT_RUN`; a `PROPERTY` test whose result is `FAILED` requires `counterexample`.

Plan: an `MBT`, `QUINT`, `ALLOY` or `MUTATION` candidate requires `plan`, even under `HOLD` (not under `DECLINE`); only those methods carry one. `{ "target": "対象の状態・操作・関係・実装箇所", "expectedEvidence": "何が観測できれば確かめたことになるか", "limits": "保証しないこと", "origin": "inference", "evidence": [] }`, all natural business language. `MBT` adds `mapping` (how model operations and observations map to the implementation's) and `coverage` (a coverage goal chosen from risk and the transitions in scope, never every path). `ALLOY` adds `scope` (search bounds and constraints), displayed as 計画時の探索範囲. `QUINT` adds nothing, but its `limits` states that the result is no proof of the implementation. A `MUTATION` candidate other than `HOLD`/`DECLINE` lists at least one existing test in `tests` (keeping its rule, as above); with no such test yet, as for a proposed rule, it is a `HOLD` explaining why. Its `expectedEvidence` states how surviving mutants split into missing tests, equivalent mutants and out of scope, and on what grounds. `limits` always displays as 保証しないこと.

Formal-model results: only an existing test with explicit `method` `QUINT` or `ALLOY` requires `counterexample` for `MODEL_COUNTEREXAMPLE`, and only `ALLOY` requires `result.scope` for `MODEL_NO_COUNTEREXAMPLE`. A test without `method` keeps accepting a bare `MODEL_*` result, and `MODEL_*` is not limited to formal-model methods. Record a repository `.qnt`/`.als` model as such an existing test only once it maps to a current rule.

### Test impact analysis (TIA)

TIA selects which tests run first on a change; it is neither a method nor a record in the model, and it reaches the target project only as a proposal. `verification.md` notes that exclusion from TIA is no reason to merge or delete whenever a `MERGE` or `DELETE` candidate exists. Fixed examples:

- Adopt: the target project's CI runs a long suite on every change, and its build tool already exposes static module dependencies. Propose running the tests depending on the changed modules first, stating that static dependencies miss runtime-loaded resources, and run the full suite for changes to configuration, the lockfile or shared infrastructure, or whenever the impact is unknown.
- Unnecessary: the whole suite already finishes in under a minute on every change. Selection would save little while risking missed tests, so propose nothing beyond running everything.
- Not run: no selection has ever been executed in this session. Report no TIA result, and never treat a test as covered, redundant or removable because a selection would or would not pick it.

An AI update keeps every prior rule, existing test and candidate ID, or moves the record into `retired`; a silently missing record is held as a conflict. Record content may be regenerated under the same ID.

## Open questions and resolutions

`unresolved` is an array of plain, nonempty question strings, not objects; the structured `{question, reason, evidence}` shape below belongs to `resolutions` only, once a question is answered. Keep contradicting code/business explanations visible until resolved. An update must retain each prior question verbatim or provide an explicit entry in optional `resolutions`: `{ "question": "元の質問と完全一致", "reason": "確認した回答・解決理由。人間の合意と実装の証拠を区別する", "evidence": [] }`. Both question and reason must be nonempty. Preserve earlier resolution entries in subsequent rounds; these records also appear in `model.md`. A renamed question must retain the original question in its resolution record, rather than silently replacing history.

# Revision protocol

The copied Markdown contains `{ "format": "domain-studio-feedback-v1", "exportId": "unique-id", "document": <edited document> }`. A new agent-produced document increments `revision` and sets `basedOn` to the received document's revision and exportId. These identify the exact submitted content, not just the session. A new revision must never reuse a revision previously used in the session. Preserve optional `revisionHistory` (an array of unique revision IDs) from the submitted document and add the submitted current revision before publishing the update. The browser accumulates this history across imports and backup restores, even if an incoming update omits it. Both `repository.name` and the pinned `repository.revision` must match the submitted document. A source rebase is not an ordinary AI update: retain the existing session and its backups, explicitly agree on the new source baseline with the human, then start a separate session and re-investigate its evidence. Do not bypass the conflict by changing export IDs. Imports that omit comments, retired records, prior evidence, or existing IDs without complete retirement records are held as conflicts. Preserve human-changed proposed node labels/kinds and edge labels/endpoints. The browser compares submitted content with the original seed, including human-created elements. To intentionally supersede such an edit, include an explicit `editResolutions` entry: `{ "id": "request", "entity": "node", "field": "label", "before": "人間の名称", "after": "再調査後の名称", "reason": "訂正理由と人間の合意・実装の根拠の区別", "evidence": [] }`. `entity` is node/edge; allowed fields are label/kind for nodes and label/source/target for edges. The target and before/after values must match the actual change. Preserve earlier entries; `model.md` includes these records. Preserve human-changed geometry; the agent can arrange newly added or untouched nodes. Keep conflicting historical citations with an explanation in the unresolved record rather than silently erasing them.

The browser stores the seed document, editable draft, and last copied document signature. It adopts an AI update automatically only when the submitted export matches the current draft and revision. Otherwise it protects the draft and exposes the pending update separately for recovery. A fresh export is necessary after additional edits. If local storage is unavailable, retain JSON backups and use the existing open page's import action for the guarded update; opening a new file alone cannot discover an unavailable browser draft.

The generator writes new files only. Five outputs are `model.md` (a per-layer Mermaid diagram for each layer present, a further "層をまたぐ関係" diagram for any edge whose endpoints fall in different layers so it stays visible rather than silently dropped, plus each node's kind and `drillInto`, every node's/edge's origin and evidence, and each rule's mapped elements), `glossary.md`, `scenarios.feature`, `changes.md`, `verification.md` (a Mermaid "検証の関係図" derived by `verificationGraph` (story → rule → existing tests and candidates, with unclassified items and orphan/duplicate notes, the same derivation as the HTML diagram), each rule with its representative examples, existing tests with their method, explored scope and counterexample, candidates grouped by method with properties and their agreement or plans and what they do not guarantee, the declined methods with reasons, boundaries, results with seeds, and remaining unknowns). All five deliverables draw from every layer present in the model, not only the business flow. The artifacts must be regenerated after AI review of semantic changes; `needsReview` flags pre-review derived content. Mermaid is an output view, not a lossless editing format.

## Projection onto the common core

`src/to-core.mjs` (`studioToCore`) reads a document and projects it onto the common core without changing the JSON, so the schemaVersion, the edit round trip and `dist/` stay as they are. The mapping rules live in `../../core/core.mjs` and are documented in [the core specification](../../references/core.md). IDs are kept, so a core item or graph entry points back to the studio record by ID.

- Rules become core rules. `origin` maps to the evidence kind (`code`→`code-verified`, `agreement`→`approved-decision`, `inference`→`inferred`, `proposal`→`unverified`). The proposal kind is `proposed` when `origin` is `proposal` or the rule's `model` is `proposed`, otherwise `current`.
- Scenarios become core examples (representative examples). A `confirmed` scenario is `code-verified`, a `draft` one `unverified`. The proposal kind follows `model`.
- Glossary entries become core terms. `confirmed` is `approved-decision`, `draft` is `unverified`; the proposal kind is `current`. An entry with an empty definition is valid in studio but cannot be a core term, so it is left out of the core and listed in `skipped`.
- Nodes and edges stay in the graph layer. Each gets an evidence kind from its `origin`. An `origin` of `proposal` always makes the item `proposed`, even in `models.current` or in an unchanged copy. For all other origins, items in `models.current` are `current`. Items in `models.proposed` are `current` only when the same ID in `models.current` has identical content. Otherwise they are `proposed`.
- `retired` records, comments, the verification records (existing tests, candidates, user stories) and the edit round trip stay in the studio layer. They are returned as they are, or not at all, and never enter the core.
- Studio has no feature concept, so the core's `features` is empty.
