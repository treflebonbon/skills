# Effect-TS ROP Patterns

この reference は Effect 3 を対象とする。適用前に対象プロジェクトの major version を確認する。Effect 4 では [公式ガイド](https://effect.website/docs/v4/error-management/error-accumulation) で API を照合する。

| 操作 | この形で書く |
| --- | --- |
| bind | 中間値や分岐がある手順は `Effect.gen` と `yield*`（推奨）。直線的な変換は `pipe` と `Effect.flatMap` |
| map | `Effect.map`。`gen` の中の純粋な変換は `const x = f(y)` |
| tee | `Effect.tap`。`Effect.tap` は成功時に元の値を返す。失敗しうる副作用は `gen` の中で `yield*` し、その後で元の値を `return` する |
| tryCatch | `Effect.try` / `Effect.tryPromise` に `catch` で型付きエラーを返させる。system boundary だけで使い、内部の Effect コードは throw しない |
| doubleMap | `Effect.mapBoth({ onSuccess, onFailure })`、または `map` と `mapError` |
| plus | fail-fast は `Effect.all`（配列も `{ name: ..., email: ... }` の struct も可）。蓄積は `Effect.validateAll(effects, (effect) => effect)` |
| 依存注入 | `class Repo extends Context.Tag("Repo")<Repo, {...}>() {}` を `gen` で `yield*` し、型の `R` に現れる |

## レビュー基準

- `yield*` は Effect 専用。純粋な値に使うと型エラー。
- `Effect.all` は fail-fast。Effect 3 の `validateAll` は各入力へ適用する関数も受け取る（[公式の例](https://effect.website/docs/v3/additional-resources/effect-vs-neverthrow#combinewithallerrors-1)）。並列にするなら `concurrency` も指定する。
- エラー型 `E` も要求 `R` も自動で合成される。`pipe` の型推論が複雑になるなら `Effect.gen` を使う。
- `catchTag` でパターンマッチするエラーは `Data.TaggedError` で定義する（`_tag` が自動で付く）。plain class なら `_tag` を手で定義する。
