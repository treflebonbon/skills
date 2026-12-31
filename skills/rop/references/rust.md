# Rust ROP Patterns

| 操作 | この形で書く |
| --- | --- |
| bind | 中間値を使う手順は `?`。関数の合成だけなら `and_then`。同じ関数で混在させない |
| map / doubleMap | `map`、`map_err` |
| tee | `inspect` / `inspect_err`（Rust 1.76 以降）。失敗しうる副作用は `?` で順に呼ぶ |
| エラー変換 | `thiserror` の `#[from]` が生成する `From` を `?` に使わせる |
| plus | 独立した検証を `Vec` に集めて `Result<T, Vec<AppError>>` を返す（宣言的な検証は `garde` / `validator`） |

tee は両方の軌道に掛け、pipeline の形を保つ。

```rust
create_order(params)
    .inspect(|order| tracing::info!("Order created: {}", order.id))
    .inspect_err(|e| tracing::error!("Order failed: {}", e))
```

## レビュー基準

- `?` は `From::from()` を暗黙に呼ぶ。同じソース型の `#[from]` variant が 2 つあるとコンパイルエラー。
- `catch_unwind` は ROP ではない。FFI 境界や thread pool などに限り、通常のエラー処理には使わない。
