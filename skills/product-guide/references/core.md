# 共通コア

`wiki`・`document`・`studio` が共有する、機能・業務ルール・代表例・用語の定義。実装は `core/core.mjs`（型は `core/core.d.mts`）。決定の理由は ADR 0012。語彙は GLOSSARY の「共通コア」「根拠区分」「提案区分」「提供状況」に従う。

## 項目

| 種類       | 必須の項目        | 備考                                                               |
| ---------- | ----------------- | ------------------------------------------------------------------ |
| 機能       | `name`            | `availability`（提供状況）を持てる。内容は形式ごとの層が付け足す   |
| 業務ルール | `id`・`statement` | 段階 (2) の時点で `wiki` のモデルには無いので、空                  |
| 代表例     | `id`・`title`     | `wiki` のモデルの `examples` から作る。`document` の受入条件が使う |
| 用語       | `term`・`meaning` |                                                                    |

`CoreItem` は全項目に共通する次の 2 項目を必須とし、`Core` は上表の種類ごとの必須項目も定める。`npm run typecheck` は `wiki`・`document` の `toCore` と `studio` の `studioToCore` の出力を検査する。実行時は `validateCore` が必須項目の欠落を拒否する。

- `evidenceKind`: 根拠区分。`code-verified` / `approved-decision` / `inferred` / `unverified`。
- `proposal`: 提案区分。`current`（現行）/ `proposed`（提案）。

提供状況（`availability`）が `proposed` の機能は、`proposal` が `current` だと拒否される。逆向き（提案区分が提案で提供状況が提供済み）は、コアでは許す。`wiki` は別枠の節を提供状況で分けるので、`wiki` のモデルでは両方向を一致させる（下記）。

## 複数の根拠を持つ項目

機能のように複数の根拠を引く項目の根拠区分は、引く根拠のうち最も強いものにする。強さは `code-verified` > `approved-decision` > `inferred` > `unverified`。本文に載せてよい（確認した）区分は `code-verified` と `approved-decision` の 2 つで、`isConfirmed` が判定する。

## studio の origin の読み替え

`studio` は段階 (3) でコアへ移る。それまでの対応を、ここで仕様として固定する。

| `origin`    | 根拠区分            | 提案区分                     |
| ----------- | ------------------- | ---------------------------- |
| `code`      | `code-verified`     | 格納先で決まる               |
| `agreement` | `approved-decision` | 格納先で決まる               |
| `inference` | `inferred`          | 格納先で決まる               |
| `proposal`  | `unverified`        | 常に提案（格納先によらない） |

格納先で決まる提案区分は、`models.current` の項目なら現行。`origin` が `proposal` の項目は、格納先と内容にかかわらず提案になる。それ以外の `models.proposed` の項目は、`models.current` の同じ ID の項目と内容が同一なら現行（変更のないコピー。内容は節点なら `data`、辺なら `data`・`label`・`source`・`target` で、位置は含まない）、違えば提案になる。合意済みの提案は、根拠区分 `approved-decision` ＋ 提案区分の提案で表す。`studio` の `retired`（編集往復用の記録）はコアに入れない。

## wiki のモデルとの対応

`wiki` のモデル JSON の形は変えない。生成の前に、検証済みのモデルから次のようにコアを作り、機能の現行・提案の振り分けと用語集をコアから読む。出力は、コアを導入する前と同じである。

- 機能の根拠区分は、機能が引く根拠（`flow`・`conditions`・`exceptions`・`constraints`・`actions`・`states`・`decision`）のうち最も強いもの。
- 機能の提案区分は、機能の任意項目 `proposal` で指定できる。省略すると、提供状況が `proposed` なら提案、それ以外は現行。
- `wiki` のモデルでは、`proposal: "proposed"` にできるのは提供状況が `proposed` の機能だけ。提供状況が `proposed` の機能を `proposal: "current"` にすることもできない。どちらも `validate` が拒否する。
- 用語集の項目は、承認済みの出典（`GLOSSARY.md`）に従うので `approved-decision`、現行。

食い違い・版の比較・判断図・状態遷移図・提供状況の表示は、`wiki` の層に残る。

## 実行基盤

コアは依存を持たない素の ESM で、Bun（`wiki` の CLI）と Node 20+（`studio`）の両方から読める。両方から読めることは、`tests/bun/product-guide-core.test.ts` と `studio/tests/core.test.mjs` が検査する。`wiki` と `studio` の生成器は、それぞれの実行基盤のまま分ける。

## studio の文書との対応

`studio` の文書は、`studio/src/to-core.mjs` の `studioToCore` でコアへ射影する。JSON は変えず、ID を保つ。業務ルール・代表例（シナリオ）・用語（用語集）がコアの項目になり、節点と辺は根拠区分と提案区分を付けたグラフ層の項目になる。`retired`・コメント・検証記録・編集往復は `studio` の層に残り、コアに入らない。

### Projection onto the common core

`studio/src/to-core.mjs` (`studioToCore`) reads a document and projects it onto the common core without changing the JSON, so the schemaVersion, the edit round trip and `dist/` stay as they are. The mapping rules live in `../core/core.mjs` and are documented in this specification. IDs are kept, so a core item or graph entry points back to the studio record by ID.

- Rules become core rules. `origin` maps to the evidence kind (`code`→`code-verified`, `agreement`→`approved-decision`, `inference`→`inferred`, `proposal`→`unverified`). The proposal kind is `proposed` when `origin` is `proposal` or the rule's `model` is `proposed`, otherwise `current`.
- Scenarios become core examples (representative examples). A `confirmed` scenario is `code-verified`, a `draft` one `unverified`. The proposal kind follows `model`.
- Glossary entries become core terms. `confirmed` is `approved-decision`, `draft` is `unverified`; the proposal kind is `current`. An entry with an empty definition is valid in studio but cannot be a core term, so it is left out of the core and listed in `skipped`.
- Nodes and edges stay in the graph layer. Each gets an evidence kind from its `origin`. An `origin` of `proposal` always makes the item `proposed`, even in `models.current` or in an unchanged copy. For all other origins, items in `models.current` are `current`. Items in `models.proposed` are `current` only when the same ID in `models.current` has identical content. Otherwise they are `proposed`.
- `retired` records, comments, the verification records (existing tests, candidates, user stories) and the edit round trip stay in the studio layer. They are returned as they are, or not at all, and never enter the core.
- Studio has no feature concept, so the core's `features` is empty.
