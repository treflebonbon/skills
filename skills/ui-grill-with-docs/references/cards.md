# 質問カードの書き方

1 ラウンドの質問を、カード JSON（`round.json`）に書く。完全な例は [examples/round.json](../examples/round.json)。生成は `scripts/sheet.ts generate`（手順と繰り越しの規則は [SKILL.md](../SKILL.md)）。

## 構成

カードは次の順に表示される。読み手は、コードや資料を読まずに、そのカードだけで答えられること。

1. 背景（`context`）: 問いが扱う概念と現在の状況を、段落の配列で書く。仕組みに依存する問いは、その仕組みの動作を先に説明する。術語は初出で定義する。
2. 図（`figure`、任意）: 構造・流れ・関係を文章だけでは説明しにくいとき、または人が図を求めたときに限る。
3. 比較モック（`mockup`、任意）: レイアウト・部品配置・navigation の比較で、文章では決められないとき。静的な HTML/CSS。図とモックに回答欄は置かない（シートが持つ）。
4. 問い（`prompt`）: 答えを 1 つに定められる疑問文にする。
5. 推奨と理由（`recommendation`）: 1 つの文字列。理由まで含める。
6. 選択肢（`choices`）: 2〜4 個。各選択肢に、選んだ場合の帰結（`consequence`、1〜2 文）を必ず付ける。
7. 自由入力: 常にシートが提供するので、「その他」の選択肢は作らない。入力はすべて未回答で始まる。

`type` は、排他なら `single`、独立して複数選べるなら `multiple`、開いた問いなら `text`（`choices` は空）。

## JSON の形

| 位置 | キー | 規則 |
| --- | --- | --- |
| round | `sessionId` `roundId` `title` | 空でない文字列。`sessionId` はセッションごとに一意で、セッション中は変えない、`roundId` はラウンドごとに変える |
| question | `id` | 英数字・`_`で始まり、英数字・`_ . : -` だけ。ラウンド内で一意。繰り越しても変えない |
| question | `title` `prompt` `recommendation` | 空でない文字列 |
| question | `type` | `single` `multiple` `text` |
| question | `context` | 空でない文字列の配列（空白だけの段落は不可） |
| question | `choices` | `single` `multiple` は 1 個以上、`text` は空配列 |
| choice | `id` `label` `consequence` | `id` は質問内で一意。`label` は短い選択肢名（コピーされる）、`consequence` は帰結（コピーされない） |
| choice | `recommended` | 任意。推奨を先頭に置き `true` にする |
| question | `figure` | 任意。`{ "svg": "<svg …>", "caption": "…" }` |
| question | `mockup` | 任意。静的 HTML。許可した要素（`div` `p` `ul` `figure` `table` など）と属性（`class` `aria-label` `role` `title` と、同一文書の `href="#id"`）だけ。それ以外は生成時に拒否される |

コピーされる Markdown に載るのは、質問の見出し・問い・選択した `label`・自由記述・コメントだけである。`context`、`consequence`、図は載らない。

## 図

- 黒線の線画にし、色を付けない。ノードが多いときは縦に並べ、矢印を交差させない。単なる直列の手順は、図にせず背景の文章で説明する。ただし、人が図を求めたときは描く。その場合、問いに関わる分岐や戻りの経路が実在するときだけそれを入れる。実在しない経路は足さず、直列のまま正確に描く。日本語の文字は 13px 前後にし、箱は幅 100px 以上にして、はみ出さないようにする。
- TikZ は `scripts/tikz-to-svg.ts` で SVG にする。TikZ を使えない環境では、手書きの SVG で描く。どちらも埋め込み前に同じ検査を通る。
- 検査は、静的な描画要素と属性だけを許可し、script・`style`・`foreignObject`・アニメーション・同一文書以外の参照・`javascript:`/`data:` URI・DOCTYPE を拒否する。拒否されたら SVG を直す。
- TikZ で使えるライブラリ: `positioning`、`arrows.meta`、`calc`、`fit`、`shapes.geometric`、`decorations.pathreplacing`。日本語は `luatexja` で組まれる。
