# Windows 版 Orca から Sprites を使う

Orca 1.4.265 と、認証済みの `Ubuntu-24.04` WSL ディストリビューション、WSL 内の `sprite` CLI を使います。レシピは `orca.yaml` の `Fly.io Sprites via WSL` です。

## 準備

1. 設定の「実験的機能 → クラウド VM」を有効にします。無効だと作成画面の実行先にレシピが出ません。
2. リポジトリの Git 管理ディレクトリに `orca-sprites.json` を置き、Fly.io の組織名を書きます。コミットされません。

   ```json
   { "org": "<Fly.io の組織名>" }
   ```

3. 作成画面で、実行先に「ワークスペースごとの環境」の `Fly.io Sprites via WSL` を選びます。`orca vm recipe doctor sprites-wsl --repo-path <UNC パス>` で `recipe.exists` が pass になることを確認できます。Windows では、この選択とワークスペースの右クリックメニューに前面操作が必要です。

## 何が Sprite に届くか

手元のリポジトリの現在のブランチ、ローカルのブランチ（未 push のコミットを含む）、タグが git bundle で届きます。作成画面で選んだ起点の SHA も含めるので、リモート追跡ブランチの先端だけが指す commit でも届きます（リモート追跡 ref そのものは送りません）。`origin` の URL は、認証情報を除いて設定します。ssh はユーザー名（`git@` など）だけを残し、それ以外はユーザー情報をすべて除きます。クエリやフラグメントを含む URL、コンマを含む URL は、Sprite を作る前に拒否します。Git・Claude・Codex の認証情報は渡しません（[ADR 0009](adr/0009-sprites-recipe-handles-no-secrets.md)）。Sprite 側の Orca は `origin/HEAD` からワークスペースを作るので、作成スクリプトは `origin/HEAD` を、作成画面で選んだ起点の SHA に固定したローカルブランチ `orca-base` に向けます。Sprite のプロジェクトルートは起点の SHA で detached にします。Orca は、プロジェクトルートでチェックアウト中のブランチ上にワークスペースを作れないためです。未コミットの変更は届きません。

## 作成後に人が行うこと

- **push**: Sprite の端末で `gh auth login` を実行します。
- **Claude・Codex**: 設定の Host メニューでワークスペースの VM を選び、Accounts の Add Account でサインインします。デスクトップの認証情報はコピーしません。リフレッシュトークンが回転して、互いにサインアウトされます。Codex のサインインは未検証です。

作成後の環境チェックは、push の試行で FAIL になることがあります。「このまま開く」で接続を続けます。

作成時に Sprite の名前を `orca-sprites-state-<ORCA_VM_INSTANCE_ID>.json` に記録します。削除時は名前と所有ラベルを照合します。作成結果や削除を確認できなかった場合は、この記録から同じ Sprite を追跡します。

ローカル検証では `lib/bun/run test tests/bun/orca-sprites.test.ts` を実行します。試験では `ORCA_SPRITES_CLI` に偽の CLI を指定します。偽の CLI は `tests/fixtures/sprite-info-<版>.txt` に記録した実機の `sprite info` 出力を返します。devShell の `sprite` の版が変わると版照合の試験が失敗するので、実機の出力を取り直してファイル名と `tests/bun/orca-sprites.test.ts` の `SPRITE_VERSION` を更新します。`vm recipe doctor` は、Windows 側で `WSLENV` を設定する4コマンドに対してリポジトリ相対コマンドの静的警告を出します。

## Orca の版を変えるとき

`origin/HEAD` の扱いは Orca 1.4.265 の次の処理に依存します。版を変えるときは、新しい版のタグで同じファイルを読み直します。

- 既定の起点の選び方（`origin/HEAD`、`origin/main`、`origin/master` の順）: [`src/shared/git/refs/git-default-base-ref.ts`](https://github.com/stablyai/orca/blob/v1.4.265/src/shared/git/refs/git-default-base-ref.ts)
- リモート追跡ブランチの起点を作成前に取得し直す処理: [`src/main/runtime/repositories/runtime-remote-tracking-base-fetch.ts`](https://github.com/stablyai/orca/blob/v1.4.265/src/main/runtime/repositories/runtime-remote-tracking-base-fetch.ts)

GitHub を読めない場合は、インストール済みの Orca の `resources/orcad-template/orcad-server.js` を `could not resolve a default base ref` で検索します。

## 削除を確認できなかった場合

記録が残る間、次の作成は拒否されます。失敗したワークスペースを Orca で「閉じる」を押しても削除処理は実行されないため、WSL で次の順に片付けます。

1. 記録の `name` と `org` を使い、`sprite -o <org> info <name>` の `Labels` が `name` と一致することを確認します。一致しない Sprite には触れません。
2. `sprite -o <org> destroy --force <name>` で削除します。
3. `sprite -o <org> list` に `name` が出ないことを確認します。
4. 記録を Git 管理ディレクトリの外へ退避します。退避後に次の作成へ進めます。

`list` に `name` がない場合は、`info` と `destroy` を省いて手順 4 に進みます。`created` が `true` でも、Orca の操作が終わった後に不在を確認できたなら、削除は済んでいます。削除後の `list` が通信エラーで確認に失敗し、記録だけが残った状態です。`created` が `false` の場合は、作成が途中で終わった可能性があります。数分後に再度 `list` で不在を確認してから退避します。
