# Elixir ROP Patterns

| 操作 | この形で書く |
| --- | --- |
| bind | `with {:ok, v} <- f() do {:ok, v} end`。boundary では必ず `else` でドメインエラーへ変換する |
| map / bind（pipeline） | `\|> map_ok(&f/1)`、`\|> bind_ok(&g/1)` |
| tee | `\|> tap_ok(fn v -> ... end)`。失敗しうる副作用は `with` の節として連ねる |
| tryCatch | `rescue` は system boundary の別関数だけに置き、`{:error, Error...}` を返す。業務ロジックには置かない |
| plus | 各検証の結果を集め、`{:error, [e]}` に蓄積する（`Enum.split_with/2`） |

再利用する pipeline の helper は module の private 関数にする。

```elixir
defp bind_ok({:ok, v}, f), do: f.(v)
defp bind_ok({:error, _} = err, _f), do: err
defp map_ok({:ok, v}, f), do: {:ok, f.(v)}
defp map_ok({:error, _} = err, _f), do: err
defp tap_ok({:ok, v} = ok, f) do
  f.(v)
  ok
end
defp tap_ok({:error, _} = err, _f), do: err
```

## レビュー基準

- `with` の `else` を省くと、マッチしない値がそのまま返り、`%Ecto.Changeset{}` などの内部型が boundary の外へ漏れる。
- `with` 内の bare `=` は二軌道の短絡に参加しない（`Credo.Check.Refactor.WithClauses` は先頭・末尾の `=` を警告する）。
- `with` ブロック内で `rescue` は使えない。必要なら別関数に切り出す。
