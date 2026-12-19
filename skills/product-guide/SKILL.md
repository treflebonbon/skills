---
name: product-guide
description: "対象のコードと承認済みの用語・仕様・ADR を調べ、根拠付きモデルから成果物を作る。第二引数の形式で出力を選ぶ。wiki は利用者向けの単体 HTML の利用ガイド、studio は人が直せる編集可能なモデリング画面、document は要件定義書の形式に沿った読取専用の単体 HTML。"
disable-model-invocation: true
---

# product-guide

同じ調査を、読者と目的に合わせた**形式**で出力する。方針は ADR 0011、語彙は `GLOSSARY.md` の「形式」「利用ガイド」「根拠区分」「文書規則」に従う。

## 引数

- 第一引数: 対象。調査するリポジトリと、必要なら Git 参照。
- 第二引数: **形式**。`studio` / `wiki` / `document` のどれか。必須。

## 形式の選択

1. 第二引数が省略されている、または 3 つのどれでもないときは、何も調べず、3 形式の一覧を次の説明つきで示して止まる。
   - `wiki`: 利用者向けの読取専用の単体 HTML（利用ガイド）。
   - `studio`: 開発者が人と一緒に直す、編集可能な作業画面。
   - `document`: 要件定義書の形式に沿った読取専用の文書。
2. `wiki` のときは、[wiki 形式の手順](references/wiki.md)に従う。実行基盤は Bun。
3. `studio` のときは、[studio 形式の手順](studio/instructions.md)に従う。実行基盤は Node.js 20 以上。
4. `document` のときは、[document 形式の手順](references/document.md)に従う。実行基盤は Bun（`wiki` と同じ CLI）。

形式ごとの依存は、それぞれの手順の冒頭にある。1 つの形式の依存が足りなくても、他の形式の動作には影響しない。
