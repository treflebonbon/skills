---
name: pr-screenshots
description: "既存 PR に、スクリーンショットや性能グラフなどの画像を1つのコメントとして添付するときに使う。ユーザーの依頼か親の作業範囲に画像添付が含まれる場合だけ使い、PR の作成・本文更新・push・コードレビューには使わない。"
---

# pr-screenshots

既存 PR に、短い説明と画像を 1 つのコメントとして添付する。ユーザーの依頼か親の作業範囲に画像添付が含まれる場合だけ投稿する（コメント投稿は外部への書込み）。画像がある、PR に UI 変更がある、というだけでは投稿せず、添付の提案にとどめる。実装・push・PR 作成・本文更新は行わない（PR 本文は上流 `pr`）。

## 実行前に確認する

- 添付を始める前に確かめる: GitHub CLI `gh`（`pr comment --attach` 対応版）、Node.js 20.19 以降、`flock`、この plugin の添付 CLI、GitHub の通常認証、対象 repository への push 権限。不足や版の疑いがあれば[依存と対応環境](DEPENDENCIES.md)を読み、そろうまで添付を始めない。
- GitHub CLI の認証は `gh auth status` で確認し、token を表示する `gh auth token` は使わない。対象 repository の push 権限がなければ添付を始めず、権限の準備を案内する。
- runtime が示すこの `SKILL.md` の絶対 path から `SKILL_ROOT` を決める。添付には `"$SKILL_ROOT/scripts/pr-screenshots-comment.mjs"` を使う。
- 撮影が必要な場合は[撮影の準備](DEPENDENCIES.md#撮影の準備)を読む。準備が足りなければ画像・原稿を保持して手順を案内する。

## 対象と画像を決める

1. 指定された PR の URL・番号と repository を解決する。指定がなければ現在の branch の PR を `gh pr view --json number,url` で調べ、URL から repository を確認する。複数候補で曖昧なら質問する。対象の `OWNER/REPO#NUMBER` と URL を表示する。PR がなければ画像を保持し、PR 作成後の再実行を案内する。
2. セッション所有の一時 directory に画像、コメント原稿、request ID、再実行コマンドを残す。指定済みの画像を優先し、依頼にない画像を追加しない。撮影には第三者の `playwright-cli` skill を使い、修正箇所と判断に必要な周辺を撮る。native app や Orca 内蔵 page は、その操作面の既存のブラウザ操作規則に従う。
3. 変更前には既存の比較 URL・環境・画像を使い、比較可能なら同じ表示幅・画面状態で変更前後を撮る。比較画像がなければ変更後と未比較理由を残し、比較のためだけに別 worktree や起動環境を作らない。機密値の写り込みを確認し、その画像は添付せず理由を残す。

## 1 つのコメントに添付する

新しい添付依頼ごとに一意な `request-id`（UUID などの一意な値。`node -e 'console.log(crypto.randomUUID())'`）を生成して保存する。同じ依頼の照会・再実行では、同じ repository・PR・ID・画像・原稿を使う。画像や説明を意図的に変えるなら新しい依頼とし、過去のコメントは残す。

日本語の短い修正説明と画像ラベルを `comment.md` に書く。説明は依頼内容と実際に確認した事実に限り、画像で確認した見た目と操作して確認した挙動を区別し、行っていない確認を実施済みと書かない。画像は通常の Markdown 画像参照で、代替テキスト、掲載位置、順序を指定する。原稿のローカル画像参照は `--image` の画像と一対一にし、掲載順に `--image` を並べる。原稿と全画像を（機密値の写り込みも）確認してから、同じ request ID で一度コメント CLI を呼ぶ。

```bash
"$SKILL_ROOT/scripts/pr-screenshots-comment.mjs" \
  --repo OWNER/REPO --pr NUMBER \
  --image /absolute/path/after.png \
  --body-file /absolute/path/comment.md \
  --request-id SAVED_REQUEST_ID
```

この CLI は GitHub CLI の `gh pr comment --attach` を使います。返された状態を確認し、`complete` の場合だけコメント URL と添付完了を報告します。画像を Git に commit しません。

## 失敗した場合

`partial`・`failed`・`unknown` は未完了として扱い、終了コードも確認する。結果 JSON の対象 PR・コメント URL・画像 path・原稿 path・不足画像・理由を読む。画像と原稿は元の場所に保持し、receipt は削除しない。

- `partial`: 画像の一部が未確認、または説明文・配置を検証できない。`reason` と `missing` で画像不足と説明文・配置の不一致を区別する。同じ request ID の再実行は投稿済みコメントの照会になる。自動で補完・修正せず、必要なら明示的な別依頼にする。
- `unknown`: 送信結果や照会結果が未確定。receipt と PR コメントを調べ、投稿済みか判定できるまで再送も別 ID の投稿もしない。
- `request-conflict`: 同じ ID を別の repository・PR・原稿・画像に使った。保存済み依頼を確認する。

`gh auth status` と対象 repository の push 権限を確認し、原因を解消してから元の画像・原稿・request ID で再開します。認証値は表示しません。完了報告には対象 PR、コメント URL または失敗理由、比較可能だったか、残したファイルの絶対 path を含めます。
