---
name: product-guide
description: "対象版のコードと承認済みの用語・仕様・ADR を調べ、根拠付きモデルから利用者向けの単体 HTML の利用ガイドを生成する。"
disable-model-invocation: true
---

# product-guide

対象版の「今、何ができるか」を、利用者向けの単体 HTML の**利用ガイド**にする。調査と文章化はあなた（エージェント）が行い、決定的な CLI がモデルを検証して HTML を生成する。語彙は `GLOSSARY.md` の「利用ガイド」「対象版」「調査範囲」「根拠区分」「提供状況」「判断図」に従う。

## 手順

1. 対象の Git 参照を `git rev-parse <ref>^{commit}` でコミット ID（40 桁）へ解決する。CLI は解決しない。ブランチ名のままモデルへ入れない。
2. 対象版のコードと、承認済みの用語・仕様・ADR を調べ、[モデル仕様](references/model.md)の JSON を書く。モデルは session 所有の scratch に置く。
3. 各主張に根拠を付ける。根拠区分は `code-verified`（対象版のコードで確認した事実）、`approved-decision`（承認済みの業務判断）、`inferred`、`unverified`。コードの事実と業務判断が食い違うときは `conflicts` に両方の主張を残す。どちらかへ寄せない。食い違いが関わる機能があれば `feature` にその機能名を書く。件数と巻末の食い違いの節への誘導が冒頭に出て、その機能の `actions` と変更点の `action` は断定せず「確定していません」の案内に置き換わる。 利用者から訂正を受けたら、コードの事実確認と業務判断を分けて反映する。承認されていない判断を `approved-decision` へ自動で格上げしない。 生成した HTML の本文と図には、`code-verified` と `approved-decision` の主張だけを載せる（確認した根拠が 1 件でもある主張は残す）。それ以外の主張は本文と図から外れ、巻末の「確認できていない事項」に平文で出る。根拠区分のバッジと線種は出さない。`public` には根拠が一切出ず、`internal` には根拠が折りたたみで残る。確認できていない手順が外れた位置には、巻末への案内を示す項目が一覧に入る。確認済みの手順の間で外れたときは、流れ図だけを出さずに注記する（先頭・末尾だけなら流れ図は出る）。全手順が外れた機能も、目的と注記を残して流れ図だけを出さない。確認済みの判断図・状態遷移図は、独立した図としてそのまま出る。
   既知の限界: `conflicts[].feature` を書かない食い違いは、冒頭の通知と巻末の節にだけ出て、どの機能の対応も保留にならない。判断図は木だけで、分岐の合流は `validate` が拒否する。
   状態を持つ対象は、機能の任意項目 `states`（初期状態・状態名・操作ラベル付きの遷移）に書くと、状態遷移図と遷移表が出る。各遷移に対象版の根拠を付ける。書き方は `references/model.md`。
4. 提供状況（`available` / `in-development` / `proposed` / `unknown`）は人から指定された値だけを書く。コミットから推定しない。未指定は `unknown`。`proposed` は現行機能と別枠に出る。`proposed` の機能を `summary` など自由記述で現行のものとして書かない（検査できない）。比較の `changes` には、`proposed` の機能を `removed` 以外で載せられない。
5. TypeScript/JavaScript のソースは、手順 2 で `collect-evidence` により対象版の構文上の根拠（シンボルと位置）を集められる（下記）。他の言語と、workflow・設定ファイル・文書（YAML・JSON・Markdown）は、対象版のファイルを読み、その根拠を `evidence` に手で記録する（自動抽出はない）。`collect-evidence` はテストの名前（`test(...)` の文字列）を集めない。
   5a. 誰が何のために複数の機能を使うかを示せるときは、トップレベルの `stories` を書く（任意）。機能名は重複させず、`stories` は存在する現行の機能（`proposed` でない）だけを参照し、各ストーリーに対象版の根拠を付ける。機能一覧の前に、ストーリー図と同じ内容の一覧が出る。`stories` がなければ図は出ない。詳細は [モデル仕様](references/model.md)。
6. 調査中に見つけたコードと承認済み判断の食い違いは、ユーザーが触れていない機能でも `conflicts` に記録する（機能の追加は不要）。
7. 比較で baseline にも `collect-evidence` を使うときは、baseline 側の ID を `BG1`… に付け替え、各根拠に `"version": "baseline"` を足してから結合する。
8. 文章は[文書規則](references/writing-rules.md)に従って書く。機械検査される規則（1 文 60 字、曖昧語、表記ゆれ）は、モデルに `"writingRules": "1"` を書くと `validate` / `generate` でエラーになる。書かなければ警告だけで生成できる。新規のモデルには `"writingRules": "1"` を付ける。
9. 読者が自分の状況を選んで取るべき対応を探す機能には、任意の `decision`（判断図。質問と選択肢の木で、結果は取るべき対応）を書く。始点は 1 つ、すべての経路が結果で終わること、規模の上限は[モデル仕様](references/model.md)。質問と結果は対象版の根拠を引く。食い違いのある機能の結果は断定されない。分岐のない手順には書かない。
10. `validate` で検証し、`generate` で出力する。
11. 最終報告に次を書く: 記録した `conflicts`（値は伏せず、両方の主張）、`unconfirmed` に回した項目、断った依頼とその理由。

```bash
skill_dir="<読み込んだ SKILL.md の絶対パスの親 directory>"
plugin_root="$(cd -- "$skill_dir/../.." && pwd -P)"
"$plugin_root/lib/bun/run" run "$skill_dir/scripts/product-guide.ts" validate model.json
"$plugin_root/lib/bun/run" run "$skill_dir/scripts/product-guide.ts" generate model.json --audience internal --out <出力親 directory>
```

`--audience` は `internal` か `public`。`--out` の親 directory は CLI が作る。出力は `<out>/<完全なコミット ID>-<audience>/index.html`。既存があれば上書きせず失敗し、強制上書きの手段はない。比較するときはモデルの `baseline` と `changes` を書く（[モデル仕様](references/model.md)）。出力先は `<out>/<対象版>-vs-<比較元>-<audience>/index.html`（`<対象版>`・`<比較元>` は完全な 40 桁のコミット ID）。未対応の入力は、黙って無視せずエラーになる。

## TypeScript/JavaScript の根拠収集

```bash
"$plugin_root/lib/bun/run" run "$skill_dir/scripts/collect-evidence.ts" <git repo> --commit <完全なコミット ID> --out evidence.json [--path <接頭辞>]
```

指定コミットの版（作業ツリーではない）から、関数・クラス・メソッド・インターフェース・型・enum・関数値の const の名前と位置を、ast-grep で集める。出力 `evidence.json` の `evidence` 配列を、モデルの `evidence` へそのまま取り込める（ID は `AG1`…。モデルの他の ID と重ならないようにする）。**収集した根拠の `kind` は全て `unverified`。** 構文上の宣言があるだけで、業務上の意味は何も示さない。ソースを読んで事実を確かめた根拠だけ、あなたが `code-verified` に変える。出力先が既にあれば上書きせず失敗する。

**大きなリポジトリでは `--path` で対象を分けて実行する。** 同梱の ast-grep（WASM）の node は GC に任せると実行中に解放されず、ファイルが多いほどメモリが増える。スクリプトはファイルごとに作った node と構文木を処理後に `free()` する（計測: 300 ファイル・36000 件の根拠で、最大メモリが約 380 MB から約 234 MB に減り、出力は同一）。ただし増加はなくならない（解放後も 1 パースあたり約 20 KB が残る計測だった）。数千ファイル規模では接頭辞で分割して実行し、`evidence` 配列は ID が重ならないように後で結合する。

## 保証の範囲

- `validate` が保証するのは構造の整合だけ。対象版 ID の形式、主張から根拠への参照、根拠の版が対象版と一致すること、`code-verified` の根拠にコミット ID とパスがあること。**実コードとの一致は、調べたあなたの責任**で、CLI は検証済みとして扱わない。
- `public` は、根拠・コミット ID・パス・シンボルをモデルから取り除いた別データから HTML を作る（投影方式）。さらに最後の安全網として、投影後の自由記述（題名・要約・操作名・用語集・未確認事項・主張・矛盾）を次で検査し、一致すれば成果物を作らず失敗する。拒否メッセージには、一致した根拠の ID と項目（例: `根拠 E1 の symbol`）を出し、値そのものは出さない。
  - **登録済みの値:** パスとコミット ID は部分一致で照合する。シンボルは識別子の境界（前後が英数字・`_`・`$` でないこと）で照合する。短い識別子（`D` など）が `PDF` のような語に紛れても拒否しないが、`D を押す` のように単独で現れれば拒否する。
  - **形式:** 7〜40 桁の小文字 16 進の ID（数字と英字の両方を含むもの）、`ADR` の後に数字が続くもの（`ADR-12`・`ADR 12`）、`issue` の後に数字が続くもの（`issue 56`・`issue #56`）、直前が英数字・`_`・`&` でない `#数字`、`origin/`・`refs/heads/` で始まるブランチ名、拡張子 `.ts`・`.js`・`.mjs`・`.py`・`.md`・`.json`・`.tsx`・`.rs`・`.go`。
  - **検出できない（書かない）:** `PR#75`・`GH-75`・`pull/75`、全角の `＃75`、`ADR_12`、`docs/adr/…` のようなパス、`.jsx`・`.mts`・`.cts`・`.cjs`・`.vue`・`.yaml`・`.sql` などの拡張子、大文字の 16 進 ID、拡張子のない登録済みのパス（`src/invoice/submit`）、接頭辞のないブランチ名（`feat/foo`）、全角や見えない文字、言い換えた内部名や一般的な語に見える識別子。
  - **誤検知:** `.md` や `.json` のような拡張子形式を含む通常の文章（例: 手順書.md）は拒否される。既知の限界で、`public` では拡張子形式を避けて書き換える。検査パターンを広げると誤検知が増えるため、広げない。
  - この検査は完全な保証ではない。**`public` の自由記述に実装詳細を書かない。** 利用者が画面と照合する操作名は `operations` に、内部のシンボルは `evidence.symbol` に分けて書く。
- `public` の共有単位は `index.html` だけ。ディレクトリ名にコミット ID が含まれるため、ディレクトリごと共有しない。
- 見た目と閲覧（ネットワーク遮断、折りたたみ、キーボード、印刷）の確認は人手で行う。手順は [検証記録](../../docs/verification.md) を参照。

依存と対応範囲は[依存関係](references/dependencies.md)を参照。
