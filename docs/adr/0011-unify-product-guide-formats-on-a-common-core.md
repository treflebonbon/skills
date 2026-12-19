---
status: accepted
---

# product-guide と domain-modeling-studio を 1 つにし、共通コアから 3 つの形式を出す

`product-guide` と `domain-modeling-studio` を 1 つの skill `product-guide` に統合し、第二引数の**形式**（`studio` / `wiki` / `document`）で出力を切り替える。第一引数は対象（リポジトリと Git 参照）。第二引数は必須で、省略時は 3 形式を示して止まる。`wiki` は従来の利用ガイド、`studio` は従来の編集可能な作業画面（付随する 5 つの生成物も `studio` に残す）、`document` は要件定義書の形式に沿った読取専用の単体 HTML である。`disable-model-invocation: true` は `studio` にも掛ける。

2 つのモデルには、事実が重なる部分と、それぞれにしかない部分がある。重なるのは、機能の条件・制約・ストーリーと、業務ルール・代表例・用語。`studio` にしかないのは、編集往復、3 層のグラフ、検証方針。`product-guide` にしかないのは、版の比較、食い違い、判断図、状態遷移図、提供状況。重なる事実と根拠を**共通コア**に集め、形式ごとの固有部分は別の層に置く。コアの全項目は 2 つの軸を持つ。

- **根拠区分**: `code-verified` / `approved-decision` / `inferred` / `unverified`。`studio` の `origin` は読み替える（`code`→`code-verified`、`agreement`→`approved-decision`、`inference`→`inferred`、`proposal`→`unverified`）。
- **提案区分**: 現行・提案。`models.current` の項目は現行になる。`origin` が `proposal` の項目は、格納先と内容にかかわらず提案になる。それ以外の `models.proposed` の項目は、同じ ID の `models.current` の項目と内容が同一なら現行（変更のないコピー。内容は節点なら `data`、辺なら `data`・`label`・`source`・`target` で、位置は含まない）、内容が異なるか `models.current` に同じ ID がなければ提案になる。格納先だけでは分類しない。合意済みの提案は、根拠区分 `approved-decision` ＋ 提案区分「提案」で表す。`studio` の `retired`（渡した版から消した案の編集往復用の記録）は共通コアに入れず、`studio` の層に残す。

`wiki` の出力は現行のままにする。提供状況が提案の機能は、別枠の節に出す。`document` は、本文を現行の項目だけにし、提案は巻末の独立した節「提案（未提供）」に平文で出す。推測と未確認は、ADR 0010 のとおり巻末の「確認できていない事項」へ回す。ADR 0010 の方針（`public` の出力に根拠を出さない、図は SVG だけ、script と外部通信なし、内部情報の走査）は `document` にも適用する。`document` に `internal` の付録は作らない。`document` の受入条件は、承認済み判断かコードで確認した事実に基づく代表例だけから作り、ないものは「未確定」と出す。

**文書規則**のうち、一文一義・一概念一語・曖昧語の禁止は 3 形式すべてに適用する。根拠区分の語を文言に書く規則は `studio` だけに残し、`validate` による機械検査は `wiki` と `document` だけにする。

導入は 3 段階に分け、それぞれ別の ticket にする。(1) 入口の統合と、旧 `domain-modeling-studio` の削除。この段階で `document` を指定したら「段階 (2) で実装予定」と表示して止まる。実行基盤は分離のまま（`wiki` は Bun、`studio` は Node 20+ と外部の `domain-modeling` skill）にする。(2) 共通コアの導入。`wiki` と `document` をそこから出す。(3) `studio` の事実をコアで表す。コアを永続化せず、文書から作る射影で足りるとした（ADR 0012）。実行基盤の統一は (2)(3) で決める。

## 検討した案

- **入口だけ統合し、モデルは別のままにする**: 小さく済む。ただし、同じ事実を 2 つのモデルで持ち続け、根拠区分と `origin` の対応が人の記憶に頼る。認知負荷の削減が入口の 1 つ化で止まる。
- **1 つのモデルに全形式を寄せる**: グラフ層と編集往復の情報が、読取専用の形式のモデルに混ざる。グラフから利用者向けの文言は作れず、機能中心のモデルからグラフ間の参照は復元できない。
- **上位の新しい名前を付ける**: 改名が GLOSSARY、ADR 0010、既存の issue の参照へ波及する。`product-guide` のまま、GLOSSARY で「形式」を定義して吸収する。
- **`document` に Word も出す**: 要望が出ていない。重い依存が加わり、ADR 0010 の単体 HTML の方針に反する。
- **`document` にも `internal` を設ける**: 形式が増えて認知負荷が上がる。公的文書の読者は根拠を辿らない。根拠は `wiki` の `internal` か `studio` で見る。
- **提案区分に「廃止」を置く**: `studio` の `retired` は業務上の廃止ではなく編集往復の記録である。版の比較は `product-guide` の `changes` が持つ。

## 結果

- 旧 `domain-modeling-studio` を削除し、第二引数を必須にする。破壊的変更なので `feat!:` で release PR に載せる。互換のための shim は置かない。
- 根拠区分と提案区分の語は、GLOSSARY を正本にする。
- 段階 (2) と (3) は、段階 (1) を実物で確認したあとに設計を確定する。
- ADR 0010 の方針は `document` にも及ぶ。ただし提案の扱いだけは `document` で変える（巻末の独立した節）。
