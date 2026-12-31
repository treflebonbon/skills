# Gleam ROP Patterns

| 操作 | この形で書く |
| --- | --- |
| bind | `use v <- result.try(f())`。pipeline では `\|> result.try(f)` |
| map | `\|> result.map(f)`。`use` の中の純粋な変換は `let` |
| tee | stdlib に `tap` はないので下の関数を定義する。失敗しうる副作用は `use _ <- result.try(...)` |
| plus | 各結果を `result.replace(Nil)` で型を揃えて `list.filter_map` でエラーを集め、`Result(a, List(e))` を返す |

```gleam
pub fn tap(over result: Result(a, e), with func: fn(a) -> Nil) -> Result(a, e) {
  case result {
    Ok(value) -> {
      func(value)
      Ok(value)
    }
    Error(e) -> Error(e)
  }
}
```

## レビュー基準

- `gleam/result` にも `gleam/function` にも `tap` はない。
- `use` は残りの関数本体をコールバックにする（continuation passing）。早期リターンではない。
- `use` で連鎖する Error 型は共通の union type に揃える。自動のエラー合成はない。
