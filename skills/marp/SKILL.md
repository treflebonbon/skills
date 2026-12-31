---
name: marp
description: Marp CLI を使ったスライド、プレゼンテーション、デッキ、デモ資料の作成や、発表用 Markdown の整理・PDF 化で使う。既存のテンプレートと内容基準を適用する。
metadata:
  topics: slides, marp, markdown, pdf, presentation
  source: treflebonbon/dotfiles
---

# Marp スライド資料

## 開始前の確認

- この `SKILL.md` と同じディレクトリの `references/slide-guidelines.md` と `references/design-template.md` を読む。読み込まれた skill のディレクトリを特定できない、または読めない場合は、場所を推測せず理由を案内して作成を始めない。
- Marp CLI（公式 npm `@marp-team/marp-cli`、確認版 [4.5.1](https://github.com/marp-team/marp-cli/releases/tag/v4.5.1)（2026-10-29）、Node.js 18 以降）が使えるか確かめる。未導入なら Nix は不要で、利用者に次のどちらかを案内してから再開する。準備先は利用者の npm cache か対象プロジェクトで、plugin の配布ディレクトリへ依存を追加しない。導入・browser 条件は [README](https://github.com/marp-team/marp-cli/blob/v4.5.1/README.md)。

  ```sh
  npx --yes @marp-team/marp-cli@4.5.1 --version
  npm install --save-dev @marp-team/marp-cli@4.5.1
  ```

- PDF・PowerPoint・画像への書き出しには [Google Chrome](https://www.google.com/chrome/)、[Microsoft Edge](https://www.microsoft.com/edge/download)、[Mozilla Firefox](https://www.mozilla.org/firefox/new/) の最新 stable 版のいずれかが要る（plugin には含めない）。依頼されていて browser がなければ、その書き出しを始めず公式導入先を案内する。HTML 出力だけなら不要。

## 作成と書き出し

- 対象の資料、出力形式、保存先を確認する。不明な点で内容や保存先の選択が変わるなら、作成前にユーザーへ尋ねる。
- 内容は slide-guidelines、frontmatter と構成は design-template に従う。theme を `default` に替えた場合は、その選択を伝える。元資料の事実と意図を保ち、依頼されていない主張や装飾、新しい theme や slide design を加えない。
- Markdown と PDF は依頼された保存先か対象プロジェクトの作業領域へ出力し、plugin 配布物、skill ディレクトリ、固定 checkout には置かない。
- 出力先に既存ファイルがあり上書きの許可が不明なら、先にユーザーへ確認する。
- 変換は次の形。`marp` がなければ `npx --yes @marp-team/marp-cli@4.5.1` を使う。ローカル画像を含み、その Markdown を信頼できる場合にだけ `--allow-local-files` を加える。

  ```sh
  marp --pdf --output <output.pdf> <slides.md>
  ```

- 完了は、変換の終了状態と出力ファイルの存在・サイズを確かめて報告したとき。
