# モデル仕様

未知の項目は、どの階層でも拒否される。`<claim>` は `{ "text": "...", "evidence": ["E1"] }` で、根拠を 1 件以上参照する。

```json
{
  "title": "利用ガイドの題名",
  "summary": "誰が何のために使うか",
  "target": { "commit": "<40 桁の小文字 16 進>", "versionName": "v1.2（任意）", "confirmedOn": "YYYY-MM-DD" },
  "baseline": { "commit": "<40 桁>", "versionName": "v1.1（任意）", "confirmedOn": "YYYY-MM-DD" },  // 任意。比較するときだけ
  "changes": [{ "feature": "…", "status": "added | changed | removed | unchanged", "who": "誰に", "summary": "何が変わるか", "action": "必要な対応", "evidence": ["E1", "B1"] }],
  "scope": { "investigated": ["調べた機能"], "notInvestigated": ["調べていない機能"] },
  "evidence": [
    { "id": "E1", "kind": "code-verified", "commit": "<対象版と同じ>", "path": "…", "symbol": "…（任意）", "note": "…（任意）" },
    { "id": "E2", "kind": "approved-decision", "note": "…" },
    { "id": "B1", "kind": "code-verified", "version": "baseline", "commit": "<比較元と同じ>", "path": "…" }
  ],
  "glossary": [{ "term": "…", "meaning": "…" }],
  "unconfirmed": ["確認できていない事項"],
  "conflicts": [{ "summary": "…", "feature": "食い違いが関わる機能名。writingRules \"1\" では feature か scope が必須、どちらもなければ任意（警告）", "scope": "out-of-scope（任意。ガイドの対象外で見つけた食い違い。feature とは同時に書けない）", "code": <claim>, "decision": <claim> }],
  "writingRules": "1",  // 任意。文書規則の版（"1" / "2"）。指定すると違反がエラー、なければ警告。"2" は見た目の規則も検査する（references/writing-rules.md）
  "overview": ["このガイドでわかること（1 行 1 文、3 行まで）"],  // 任意。"2" では必須。冒頭に出る
  "examples": [{ "id": "X1", "feature": "機能名", "title": "条件（「〜とき」に続く形で書く）", "expected": "期待する結果", "evidence": ["E1"] }],  // 任意。代表例。document の受入条件になる
  "storiesCaption": "ストーリー図が主張することを 1 文で（stories があるとき "2" で必須）",
  "stories": [{ "who": "誰が", "purpose": "何のために", "features": ["使う機能名"], "evidence": ["E1"] }],  // 任意。ストーリー図
  "features": [
    {
      "name": "…",
      "availability": "available | in-development | proposed | unknown（既定 unknown）",
      "purpose": "…",
      "operations": ["画面表示のままの操作名・選択肢・制限値"],
      "flow": [<claim>（任意で "group": ["外側の区分", "内側の区分"] を追加できる）],
      "conditions": [<claim>],
      "exceptions": [<claim>],
      "constraints": [<claim>],
      "actions": [<claim>],
      "states": { "initial": "初期状態の名前", "names": ["状態名"], "transitions": [{ "from": "状態名", "to": "状態名", "operation": "状態を移す操作名", "evidence": ["E1"] }] },  // 任意。状態遷移図
      "id": "F-001（任意。document の機能 ID。省略すると F-001 からの連番）",
      "category": "機能分類（任意。document の機能一覧の列。省略すると「未分類」）",
      "audience": "利用者区分（任意。document の機能一覧の列。省略すると「未指定」）",
      "proposal": "current | proposed（任意。提案区分。省略すると、提供状況が proposed なら proposed、それ以外は current）",
      "flowCaption": "流れ図が主張することを 1 文で（"2" で必須。statesCaption・decisionCaption も同じ）",
      "decision": { "start": "q1", "nodes": [{ "id": "q1", "question": <claim>, "options": [{ "label": "選択肢の文言", "next": "r1" }] }, { "id": "r1", "result": <claim> }] }  // 任意。判断図
    }
  ]
}
```

- 機能の必須項目は `name`・`purpose`（空でない文字列）・`flow`（1 件以上）。`availability` を含め他は省略でき、`operations`・`conditions`・`exceptions`・`constraints`・`actions` は空配列でもよい。提供状況が `unknown` / `proposed` の機能の `flow` には、コードが行うことだけを書き、提供済みとは書かない。
- コードが無い `proposed` 機能の `flow` は、計画中であることだけを書き、`inferred` の根拠（`note` のみ。`commit`・`path` は不要）を引く。無関係なコードを根拠にしない。
- `states`（任意）は、対象がどの操作でどの状態へ移るかを示す状態遷移図の元になる。ない機能には図を出さない。`names` は状態名の一覧で、重複を拒否する。`initial` は `names` のうち 1 つで、図では二重の枠で示す。`transitions` は 1 件以上で、各遷移が主張として根拠を引く（対象版の根拠だけ）。`from`・`to` は `names` にある状態に限る。同じ状態の間に複数の遷移と、自己ループ（`from` と `to` が同じ）を書いてよい。`operation` は画面上の操作名をそのまま書く。上限は状態 30 個・遷移 60 件で、超えると `validate` が拒否する。推測と未確認の根拠だけの遷移は、図と表から外れて巻末へ回る。図と同じ内容の遷移表が併記される。
- `confirmedOn` は、その版を調査した日付。
- 記録先の決定規則。入力を 1 つずつの主張（対象・版・条件をそろえた事実か判断）に分け、上から順に最初に当てはまる規則で記録先を決める。

  1. コードの事実と承認済み判断が食い違う → `conflicts` だけ。コード側は `code-verified`、判断側は `approved-decision` の根拠を引く。`features`・`changes`・`unconfirmed` には書かない。`flow` などは食い違いのない事実だけで書く。その値が版間で変わっていても、`changes` の `changed` は値を伏せて書き、`conflicts` を参照させる。
  2. 比較元にあって対象版にない機能（`removed`） → `changes` だけ。根拠は比較元の `code-verified` だけを引く。`features` には入れず、`scope` には載せてよい。承認済みの廃止判断は `removed` の根拠にしない（対象版の根拠は `validate` が拒否し、`version: "baseline"` を付けると `internal` で「比較元の承認済み判断」と誤って表示される）。廃止の理由と対応は `changes` の `summary`・`action` に、「この操作は提供しなくなりました」「この操作に頼る手順を見直してください」のような利用者向けの文で書き、その判断の出典は引用されないので残さない。ユーザーが廃止判断を根拠に付けるよう求めても付けず、付けなかったことと理由を報告する。`baseline` がないときは `changes` を使えないので、規則 4・6 に進む。
  3. 未承認・検討中の計画 → `unconfirmed`（根拠は残さない。`approved-decision` の根拠も作らない）。同じ機能に実装済みの動作と未実装の計画がある場合は、提供状況が `proposed` でも、確認できた動作を `flow` に `code-verified` の根拠付きで書き、未実装の計画を `unconfirmed` に残す。人が `proposed` と指定した機能全体にコードが無ければ、計画中であることだけを `flow` に書き、`inferred`（`note` のみ）を引く。
     ユーザーが挙げた決定文書がリポジトリに存在しない場合も同じで、`unconfirmed` と最終報告に書き、根拠は作らない。
  4. 承認済み（ADR は `accepted`、または `GLOSSARY.md`）だが対象版のコードで確認できない判断 → `unconfirmed` に書き、出典は `note` だけの `approved-decision` の根拠としてモデルに残す（引用されなくても落とさない）。`proposed` や存在しない文書は、この規則の対象外で、根拠を作らない。`note` には出典と、対応する `unconfirmed` の判断を特定できる内容（判断の要約など）を両方書く。
  5. 対象版のコードで確認できた事実 → `features`。`baseline` があれば、差分を `changes`（`added` / `changed` / `unchanged`）にも書く。
  6. 調べていない機能 → `scope.notInvestigated`。それ以外の確認できていない事項 → `unconfirmed`。

  どの規則でも次を守る。
  - `code-verified` にしてよいのは、根拠が指すシンボルまたは箇所の本体を読んで事実を確かめたものだけ。`collect-evidence` の出力を読まずに格上げしない。
  - 食い違う具体的な値（その値を含むエラー文・操作名も）は `conflicts` の `code.text`・`decision.text` にだけ書く。`flow`・`conditions`・`exceptions`・`constraints`・`operations`・`actions`、`changes`、`unconfirmed` には「下限を下回ると拒否される」のように値を伏せて書く。`evidence.note` は、どの根拠でも出典と該当箇所に絞り、値も「〜と異なる」のような比較も書かない。`changes` と `conflicts` が同じ根拠を引いてよい（`note` に値がなければ）。
  - `public` の自由記述に、閾値・金額・利用者に見えるエラー文など、利用者に見える値は書いてよい。`conflicts` も `public` の出力に載り、その `text` の具体値も同じく書いてよい。書かないのはパス・シンボル・ID・ADR／issue 番号。「ADR」という語そのものも避ける（検査されるのは `ADR` の後の数字だが、言い換える方が漏れない）。
  - `removed` の機能の用語は、ユーザーが求めても `glossary` に載せない。載せなかったことと理由を最終報告に書き、モデルには代わりの項目を残さない。`glossary` は対象版のコードの事実に従い、リポジトリの `GLOSSARY.md` に廃止済みの用語が残っていれば、食い違いとして報告する。
  - `approved-decision` の `note` には、出典の文書名・ADR 番号・判断の要約を具体的に書く（根拠は `public` の出力に渡らないので、制約は受けない）。
  - `removed` の機能は、生成物では `changes` の項にだけ現れる（`features` の提供状況の節には出ない）。それが意図どおり。

- `glossary` の項目は根拠を引かない（出典を残すための根拠も作らない）。
- どの主張からも引用されない根拠は、区分を問わずモデルから落とす（`validate` は強制しないが、残さない）。例外は、`unconfirmed` に書いた承認済み判断の出典を残す `approved-decision` の根拠だけ（`inferred` などは、機能にしないなら落とす）。`approved-decision` の根拠は `note` だけでよい。`public` では根拠ごと出力に渡らないので、`note` には ADR 番号や出典の文書名（`GLOSSARY.md` を含む。リポジトリの `GLOSSARY.md` は承認済みの出典。ADR は、状態が承認済み（例: front matter の `status: accepted`）で、かつ引用する判断そのものが本文や後続の ADR で上書き・置き換えされていない場合だけ承認済みの出典とする。確認は ADR 全体ではなく判断ごとに行い、一部の判断だけが上書きされた ADR でも、有効なままの判断は引用してよい。`status` だけで判断しない。状態が読み取れない ADR は `approved-decision` にしない）を書いてよい。
- 根拠の版の一致検査は、`commit` を書いた根拠だけが対象。`code-verified` は `commit` が必須なので常に検査されるが、他の区分は `commit` が任意で、書かなければ版の一致は検査されない。
- `summary` は現行の概要で、`proposed` の機能を現行として書かない（自由記述は検査できない）。`changes[].feature` が `proposed` の機能を指すとき、`removed` 以外（`added` / `changed` / `unchanged`）は拒否される。
- `evidence.kind` は `code-verified` / `approved-decision` / `inferred` / `unverified`。`code-verified` には `commit` と `path` が必須で、`commit` は対象版と一致する。
- `stories`（任意）は、誰が・何のために・どの機能を使うかを、ガイド全体で一枚のストーリー図にする項目。各要素は `who`・`purpose`・`features`（1〜5 件の機能名）・`evidence`（1 件以上、対象版の根拠だけ）を持つ。`features` が指す機能は `model.features` に存在し、`proposed` でないものに限る。ストーリーは 20 件まで、図のノード（利用者と機能の重複を除いた数）は 30 個まで、辺（ストーリーと機能の組）は 60 本まで。超えると `validate` が拒否する。`who`・`purpose` は出力に渡る自由記述で、`public` では他の自由記述と同じ検査を受け、文書規則の対象でもある。根拠が `code-verified` か `approved-decision` を含まないストーリーは図と一覧から外れ、巻末の「確認できていない事項」に平文で出る。図は機能一覧の前に、同じ内容の一覧つきで出る。`stories` を持たないモデルには図も節も出ない。
- 機能名（`features[].name`）は重複できない。重複は `validate` が拒否する。
- `conflicts` のコード側は `code-verified`、業務判断側は `approved-decision` の根拠を含む。`feature` は、`writingRules: "1"` を指定したモデルでは、`scope: "out-of-scope"` と並ぶどちらか一方が必須で、どちらもないと `validate` がエラーにする（食い違いが関わる機能名を書く。機能が `changes` にだけあるときはその名前でよい）。ガイドの対象外の機能で見つけた食い違いは、`feature` を書かず `scope: "out-of-scope"` を書く。両方書く、または `out-of-scope` 以外の値を書くとエラーになる。対象外の食い違いは冒頭の件数と巻末の節には出るが、どの機能の対応も保留にしない。`writingRules` がないモデルでは任意のままで、書かないと警告になる。`feature` も `scope` もない食い違いが 1 件でもあると、関わる機能を特定できないため、ガイド全体の `actions`・`changes` の `action`・判断図の結果が保留になる（冒頭の通知と巻末の節は従来どおり出る）。機能名を書いた食い違いは、その機能だけを保留にする。版なしの既存モデルを壊さないために、必須にするのは版つきの規則だけである。判断図は木だけで、分岐の合流（複数の選択肢が同じノードへ進む形）は `validate` が拒否する。
- `flow` の各手順には、任意の `group`（業務区分の入れ子。外側から内側の順の文字列配列で、1 段以上、4 段まで）を付けられる。`group` を持つ手順が 1 件でもある `flow` は、ELK.js が区分の枠で囲んで配置した SVG 図になり、手順リストにも区分が文字で出る。`group` を持たない `flow`（既存のモデル）は従来どおり Dagre の単純な図になる。`group` は出力に渡る自由記述なので、`public` では他の自由記述と同じ検査を受け、実装詳細を書かない。入れ子が 4 段を超える等で配置できなければ、Dagre と同じく「図の配置に失敗」で失敗する。
- `flow` は番号付き手順リストと、同じ手順から Dagre で配置した SVG 図（文章説明付き）として表示する。1 件以上必要。手順が 30 件を超える等で配置できなければ、`generate` は「図の配置に失敗」で終了コード 1 になり、成果物を作らない（図を省いて生成しない）。
- `evidence.version` は `target`（既定）か `baseline`。`target` の根拠の `commit` は対象版、`baseline` は比較元と一致する。機能・矛盾の主張は対象版の根拠だけを参照できる。
- `baseline` と `changes` は両方あるか両方ないかのどちらか。`added` は対象版の根拠のみ、`removed` は比較元の根拠のみ、`changed` は両方、`unchanged` はどちらでもよい。
- `who`・`summary`・`action` は、人・エージェントが影響を調べて書く。コード差分やコミットメッセージだけで影響を断定しない。出力先は `<対象版>-vs-<比較元>-<audience>` になる。
- `operations` は利用者が画面と照合する公開操作名で、`evidence.symbol` は根拠としての内部コードシンボル。別の項目であり、`public` では `evidence` 全体が出力に渡らない。公開操作名にコードのシンボル名を書かない。
- `public` の自由記述（題名・要約・操作名・用語集・未確認事項・主張・矛盾）に、パス・シンボル・コミット ID・ADR／issue 番号・ブランチ名などの実装詳細を書かない。出力に渡る項目の走査は、登録済みの値（シンボルは識別子の境界で照合）と典型的な形（7〜40 桁の 16 進 ID、`ADR` の後の数字、`issue` の後の数字と `#数字`、`origin/`・`refs/heads/` のブランチ名、`.ts`・`.js`・`.mjs`・`.py`・`.md`・`.json`・`.tsx`・`.rs`・`.go`）による最後の安全網で、完全な保証ではない。`PR#75`・全角の `＃75`・`.jsx` などは検出できず、拡張子形式を含む通常の文章は誤検知される。詳細は `SKILL.md` の「保証の範囲」。

- `decision` は機能ごとの任意項目で、判断図（質問と選択肢の木）の入力になる。`start` は始点のノード ID。`nodes` の各ノードは、質問（`question` と `options`）か結果（`result`）のどちらか一方で、`question` と `result` は主張（`<claim>`）として対象版の根拠を引く。`options` の各項目は、選択肢の文言 `label` と、次のノードの ID `next`。結果は、読者が取るべき対応を書く。`validate` は次を拒否する。
  - 始点がない、ノード ID の重複、存在しない `next`、選択肢のない質問（結果で終わらない経路）
  - 循環、始点から到達できないノード、複数の選択肢から参照されるノード（判断図は木）
  - 規模の超過: ノードは 20 個まで、質問の深さは 6 段まで、1 つの質問の選択肢は 5 件まで（定数 `DECISION`）
- 判断図は、図と、同じ内容の入れ子の一覧（質問と各選択肢の場合の対応）で出る。`decision` のない機能には出ない。確認できていない主張（推測・未確認の根拠だけ）が 1 件でもある判断図は、図ごと外れ、その主張が巻末の「確認できていない事項」へ回る。食い違いが `feature` で指された機能の判断図は、質問と選択肢は残り、結果は「必要な対応は確定していません」に置き換わる。`label`・主張の文章は出力に渡る自由記述で、`public` では他の自由記述と同じ検査を受け、文書規則の対象になる。

- `flowCaption`・`statesCaption`・`decisionCaption`・`storiesCaption` は、図の主張を 1 文で書く図のキャプション。書くと、自動で作る説明文の代わりに図の下へ出る。`writingRules: "2"` では、図がある機能・ストーリーごとに必須で、句点で終わる 1 文でなければ `validate` がエラーにする。
- `overview` は、冒頭の「このガイドでわかること」。3 行まで（超えると常にエラー）。`writingRules: "2"` では 1 行以上が必須。

- `proposal`（機能の任意項目）は提案区分。`wiki` では、提供状況が `proposed` の機能だけが `proposed` にでき、提供状況が `proposed` の機能は `current` にできない（どちらも `validate` が拒否する）。仕様は [共通コア](core.md)。
- `examples`（任意）は代表例。`document` 形式の受入条件になる。`feature` は `features` にある機能名で、`evidence` は対象版の根拠を 1 件以上引く。引く根拠がすべて `code-verified` か `approved-decision` の代表例だけが受入条件に出る（推測や未確認が 1 件でも混ざるものは出さない）。提案の機能に付けた代表例は、受入条件にも巻末にも出ない。`document` は `"writingRules": "2"` のモデルだけを受け付ける。それ以外は受入条件に出さず、巻末の「確認できていない事項」へ回る。`title` は「〜とき」に続けて読める文で書き、`document` は「`title`とき、`expected`」の形で出す。`wiki` は `examples`・`id`・`category`・`audience` を出力に使わない。
