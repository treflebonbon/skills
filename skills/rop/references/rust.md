# Rust ROP Patterns

| 操作 | この形で書く |
| --- | --- |
| bind | 中間値を使う手順は `?`。関数の合成だけなら `and_then`。同じ関数で混在させない |
| map / doubleMap | `map`、`map_err`。`?` の連なりの中の純粋な変換は `?` なしで直接呼ぶ |
| tee | `inspect` / `inspect_err`（Rust 1.76 以降）または独自の tap。失敗しうる副作用は `?` で順に呼ぶ |
| エラー変換 | `thiserror` の `#[from]` が生成する `From` を `?` に使わせる |
| plus | 独立した検証を `Vec` に集めて `Result<T, Vec<AppError>>` を返す（宣言的な検証は `garde` / `validator`） |

両軌道を記録する例（掛ける軌道は依頼と元の挙動に合わせる）:

```rust
create_order(params)
    .inspect(|order| tracing::info!("Order created: {}", order.id))
    .inspect_err(|e| tracing::error!("Order failed: {}", e))
```

## レビュー基準

- `?` は `From::from()` を暗黙に呼ぶ。同じソース型の `#[from]` variant が 2 つあるとコンパイルエラー。
- `catch_unwind` は ROP ではない。FFI 境界や thread pool などに限り、通常のエラー処理には使わない。
