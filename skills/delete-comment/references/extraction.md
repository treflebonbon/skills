# コメント抽出の手順

調べるリポジトリの中で、この skill の `scripts/extract-comments.mjs` を実行する（Node.js と `ast-grep` が必要）。

```sh
node <skill-dir>/scripts/extract-comments.mjs [--ref <コミット>] [--direct] [--exclude <パス>]... [<対象パス>]
```

対象版の TypeScript/JavaScript の通常ファイルを読み取り専用で走査し、JSON を出力する。パスはすべてリポジトリのルートからの相対で、リテラルとして扱う。`--direct` はディレクトリ直下だけ、`--exclude` はファイルまたはディレクトリの除外（複数可）。終了コードは 0 が出力成功、1 が Git の失敗、2 が引数の誤りかコマンド不足。

出力の読み方:

- 構文エラーが見つかったファイル（`syntaxErrorNodes` が 1 以上）や診断できなかったファイル（`diagnosisError` あり）は、検出済み件数（0 件を含む）と未確認範囲を示し、ファイル全体の件数は未確定とする。
- パーサーが欠落トークンだけを挿入し `ERROR` ノードを作らない構文エラーは、この診断では検出できないので、`syntaxErrorNodes` が 0 でも構文が正しいとは断定せず、未確認範囲に含める。確かめる手段の例: 出力の `revision` の blob（`git cat-file blob <revision>:<path>`）をリポジトリの外へ書き出し、TypeScript と `.jsx` は `bun build --no-bundle`、`.js`・`.mjs`・`.cjs` は `node --check` で構文を解析する。作業ツリーのファイルは使わない。
- `astGrepIgnore` が true のファイルは走査結果からコメントが欠けることがあるため、別の構文解析器で補うか、集計の未確認範囲として示す。
- `failed` はコメントの抽出に失敗したファイル。対象と理由を報告し、件数は未確定とする。
- `unsupported` と `nonRegular` は未解析。別言語は対応する grammar とコメントのノード種別を確認して、同じ規則で解析する。
- 抽出の欠落、診断の失敗、`ast-grep-ignore` が残る限り、総数は未確定とする。

この script が使えない場合（Node.js や `ast-grep` がないなど）は、同じ版の追跡済みの通常ファイルを `git ls-tree` と `git cat-file blob` で読み、使える構文解析器で同じ範囲と規則のとおりに抽出する。`ast-grep scan --stdin` を使うなら `kind: comment` と `kind: ERROR` を実行し、0 始まりの行番号に 1 を足す。
