# Gleam ROP Patterns

| 操作 | この形で書く |
| --- | --- |
| bind | `use v <- result.try(f())`。pipeline では `\|> result.try(f)` |
| map | `\|> result.map(f)`。`use` の中の純粋な変換は `let` |
| tee | stdlib に `tap` はないので、下の関数を定義するかインラインで書く。失敗しうる副作用は `use _ <- result.try(...)` |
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

plus の例（成功値は元の Result から取り出し、失敗はエラーだけを集める）:

```gleam
pub fn validate(params: Params) -> Result(ValidatedParams, List(AppError)) {
  let name_result = validate_name(params)
  let email_result = validate_email(params)
  let age_result = validate_age(params)

  let errors = collect_errors([
    name_result |> result.replace(Nil),
    email_result |> result.replace(Nil),
    age_result |> result.replace(Nil),
  ])

  case errors {
    [] -> {
      let assert Ok(name) = name_result
      let assert Ok(email) = email_result
      let assert Ok(age) = age_result
      Ok(ValidatedParams(name:, email:, age:))
    }
    errs -> Error(errs)
  }
}

fn collect_errors(results: List(Result(Nil, AppError))) -> List(AppError) {
  list.filter_map(results, fn(r) {
    case r {
      Error(e) -> Ok(e)
      Ok(_) -> Error(Nil)
    }
  })
}
```

## レビュー基準

- `gleam/result` にも `gleam/function` にも `tap` はない。
- `use` は残りの関数本体をコールバックにする（continuation passing）。早期リターンではない。
- `use` で連鎖する Error 型は共通の union type に揃える。自動のエラー合成はない。
