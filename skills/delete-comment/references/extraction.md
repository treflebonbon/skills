# コメント抽出の手順

調べるリポジトリの中で、この skill の `scripts/extract-comments.mjs` を実行する（Node.js と `ast-grep` が必要）。

```sh
node <skill-dir>/scripts/extract-comments.mjs [--ref <コミット>] [--direct] [--exclude <パス>]... [<対象パス>]
```

対象版の TypeScript/JavaScript の通常ファイルを読み取り専用で走査し、JSON を出力する。パスはすべてリポジトリのルートからの相対で、リテラルとして扱う。`--direct` はディレクトリ直下だけ、`--exclude` はファイルまたはディレクトリの除外（複数可）。終了コードは 0 が出力成功、1 が Git の失敗、2 が引数の誤りかコマンド不足。

出力の読み方:

- `syntaxErrorNodes` が 1 以上のファイルは構文エラーあり。検出済み件数（0 件を含む）と未確認範囲を示し、ファイル全体の件数は未確定とする。
- `syntaxErrorNodes` が 0 でも、構文が正しいとは断定しない。パーサーが欠落トークンだけを挿入する構文エラーは `ERROR` ノードにならないので、件数を確定するには、ファイルを実行しない別の構文解析（TypeScript は `bun build --no-bundle` などの transpile、JavaScript は `node --check`）でも確かめ、エラーがなければ確定とする。エラーが出たか確かめられないファイルは未確認範囲に含める。
- `astGrepIgnore` が true のファイルはコメントが欠けることがある。別の構文解析器で補うか、集計の未確認範囲として示す。
- `failed` は解析器が失敗したファイル。対象と理由を報告し、件数は未確定とする。
- `unsupported` と `nonRegular` は未解析。別言語は対応する grammar とコメントのノード種別を確認して、同じ規則で解析する。

Node.js がない環境では、`git ls-tree` と `git cat-file blob` で対象版を読み、`ast-grep scan --stdin` を `kind: comment` と `kind: ERROR` で実行する。行番号は 0 始まりなので 1 を足す。
