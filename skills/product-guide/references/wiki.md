# wiki 形式

対象版の「今、何ができるか」を、利用者向けの単体 HTML の**利用ガイド**にする。調査と文章化はあなた（エージェント）が行い、決定的な CLI がモデルを検証して HTML を生成する。語彙は `GLOSSARY.md` の「利用ガイド」「対象版」「調査範囲」「根拠区分」「提供状況」「判断図」に従う。

## 手順

1. 対象の Git 参照を `git rev-parse <ref>^{commit}` で 40 桁のコミット ID に解決する（CLI は解決しない）。
2. 対象版のコードと、承認済みの用語・仕様・ADR を調べ、[モデル仕様](model.md)の JSON を session 所有の scratch に書く。
3. 各主張に根拠を付ける。根拠区分は `code-verified`（対象版のコードで確認した事実）、`approved-decision`（承認済みの業務判断）、`inferred`、`unverified`。本文と図に載るのは前の 2 つだけで、ほかは巻末の「確認できていない事項」に回る。コードの事実と業務判断が食い違うときは、どちらかへ寄せず `conflicts` に両方の主張を残し、`feature` か `"scope": "out-of-scope"` を書く（モデル仕様）。触れていない機能で見つけた食い違いも記録する。利用者から訂正を受けたら、コードの事実確認と業務判断を分けて反映し、承認されていない判断を `approved-decision` に自動で格上げしない。
4. 提供状況（`available` / `in-development` / `proposed` / `unknown`）は人が指定した値だけを書き、コミットから推定しない（未指定は `unknown`）。`proposed` は現行と別枠に出るので、`summary` などの自由記述で現行のように書かない（検査できない）。
5. TypeScript/JavaScript は `collect-evidence`（下記）で構文上の根拠を集められる。他の言語、workflow、設定、文書は対象版のファイルを読んで `evidence` に手で書く。テスト名は収集されない。
6. 図は[読者の問いから図を選ぶ](model.md#読者の問いから図を選ぶ)に従い、[担当と受け渡し](model.md#担当と受け渡しを示す流れ図)は各手順の根拠で確かめる。必要な機能にだけ `decision`（読者が状況を選んで対応を探す判断図）、`stories`（複数機能の使い手と目的）を書く。分岐のない手順に `decision` は書かない。
   状態を持つ対象は、機能の任意項目 `states`（初期状態・状態名・操作ラベル付きの遷移）に書くと、状態遷移図と遷移表が出る。各遷移に対象版の根拠を付ける。書き方は `references/model.md`。
7. 文章は[文書規則](writing-rules.md)に従う。新規のモデルには `"writingRules": "2"` を付け、`overview`（3 行まで）と図ごとの 1 文のキャプションを書く。9 ノードを超える図の警告が出たら図を分ける。
8. `validate` で検証し、`generate` で出力する。
9. 最終報告に書く: 記録した `conflicts`（値を伏せず両方の主張）、`unconfirmed` に回した項目、断った依頼とその理由。

```bash
skill_dir="<読み込んだ product-guide/SKILL.md の絶対パスの親 directory>"
plugin_root="$(cd -- "$skill_dir/../.." && pwd -P)"
"$plugin_root/lib/bun/run" run "$skill_dir/scripts/product-guide.ts" validate model.json
"$plugin_root/lib/bun/run" run "$skill_dir/scripts/product-guide.ts" generate model.json --audience internal --out <出力親 directory>
```

`--audience` は `internal`（根拠を折りたたみで残す）か `public`（根拠を出さない）。出力は `<out>/<完全なコミット ID>-<audience>/index.html`、比較（モデルの `baseline` と `changes`）するときは `<out>/<対象版>-vs-<比較元>-<audience>/index.html`。`--out` の親 directory は CLI が作る。既存の出力は上書きせず失敗し、強制上書きはない。未対応の入力は黙って無視せずエラーになる。

## TypeScript/JavaScript の根拠収集

```bash
"$plugin_root/lib/bun/run" run "$skill_dir/scripts/collect-evidence.ts" <git repo> --commit <完全なコミット ID> --out evidence.json [--path <接頭辞>] [--baseline]
```

指定コミットの版（作業ツリーではない）から、関数・クラス・メソッド・インターフェース・型・enum・関数値の const の名前と位置を集める。`evidence` 配列はモデルへそのまま取り込める（ID は `AG1`…、`--baseline` は比較元用で `BG1`… と `"version": "baseline"`）。**`kind` は全て `unverified`。** 宣言があるだけで業務上の意味は示さないので、ソースを読んで確かめた根拠だけを `code-verified` に変える。出力先が既にあれば上書きせず失敗する。数千ファイル規模では `--path` の接頭辞で分割して実行し（メモリが増え続けるため）、ID が重ならないように結合する。

## 保証の範囲

- `validate` が保証するのは構造の整合だけ。**実コードとの一致は、調べたあなたの責任。**
- `public` は根拠・コミット ID・パス・シンボルを除いた別データから HTML を作り、自由記述と最終 HTML の読める文字を走査して、一致すれば成果物を作らず失敗する（一致した根拠 ID と項目だけを表示し、値は出さない）。
  - 検出するもの: 登録済みのパス・コミット ID（部分一致）とシンボル（識別子の境界で照合）、16 進の ID（7〜39 桁は小文字英字と数字の混在、40 桁は小文字 16 進）、`ADR` や `issue` の後の数字、`#数字`、`origin/`・`refs/heads/` のブランチ名、拡張子 `.ts`・`.js`・`.mjs`・`.py`・`.md`・`.json`・`.tsx`・`.rs`・`.go`。
  - 検出できないもの（書かない）: `PR#75`・`GH-75`・`pull/75`、全角の `＃75`、`ADR_12`、`docs/adr/…` などのパス、拡張子のない登録済みパス、ほかの拡張子（`.jsx`・`.yaml`・`.sql` など）、大文字の 16 進 ID、接頭辞のないブランチ名、全角や見えない文字、言い換えた内部名。
  - 通常の文章の拡張子形式（手順書.md など）も拒否される。書き換えて避ける。検査は完全な保証ではないので、**`public` の自由記述に実装詳細を書かない。** 画面の操作名は `operations`、内部シンボルは `evidence.symbol` に分ける。
- `public` の共有単位は `index.html` だけ。ディレクトリ名にコミット ID が含まれる。
- 見た目と閲覧（ネットワーク遮断、折りたたみ、キーボード、印刷）の確認は人手で行う（[検証記録](../../../docs/verification.md)）。

Bun がないなど依存の問題は[依存関係](dependencies.md)を参照。
