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
- コードが無い `proposed` 機能の `flow` は、計画中であることだけを書き、`inferred` の根拠（`note` のみ。`commit`・`path` は不要）を引く。無関係なコードを根拠にしない。全手順の根拠が `inferred` だけの提案は、`wiki` と `document` の提案の節に機能名と目的を載せ、計画中であることを示す手順は「確認できていない事項」に重ねて載せない。個別の未確認事項は `unconfirmed` に書く。
- `states`（任意）は状態遷移図と遷移表の元。`names` は重複のない状態名、`initial` はその 1 つ、`transitions` は 1 件以上で、各遷移が対象版の根拠を引く。同じ状態間の複数の遷移と自己ループは書いてよい。`operation` は画面の操作名のまま書く。上限は状態 30・遷移 60。推測・未確認だけの遷移は図と表から外れて巻末へ回る。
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
- `stories`（任意）はストーリー図の元。各要素は `who`・`purpose`・`features`（現行の機能名 1〜5 件。`proposed` は不可）・`evidence`（対象版の根拠 1 件以上）。上限は 20 件、ノード 30、辺 60。`who`・`purpose` は出力に渡る自由記述で、`public` の検査と文書規則の対象。`code-verified` か `approved-decision` を含まないストーリーは巻末へ回る。`document` には出ない。
- 機能名（`features[].name`）と、`changes`・`conflicts`・`examples`・`stories` からの参照は、前後の空白を取り除き、途中の半角空白・タブ・改行・改ページの連続を半角空白 1 つに揃える。揃えた後に機能名が重複すると `validate` が拒否する。
- 次の項目も機能名と同じ規則で空白を揃える。
  - 機能 ID（`features[].id`）は、現行の機能の間で省略時の連番も含めて重複を拒否する。
  - 状態名（`states.names`）は、空白を揃えてから重複を検査する。初期状態（`initial`）と遷移の両端（`from`・`to`）も同じ規則で照合する。
  - ストーリーの利用者（`stories[].who`）は、同じ名前なら図で一つの枠にまとめる。一つのストーリーで同じ機能を複数回参照すると拒否する。別のストーリーからは同じ機能を参照できる。
- `conflicts` のコード側は `code-verified`、業務判断側は `approved-decision` の根拠を含む。関わる機能名を `feature`（`changes` にだけある機能でもよい）に、ガイドの対象外の機能なら `scope: "out-of-scope"` を書く。`writingRules: "1"`・`"2"` ではどちらか一方が必須（版なしは警告）。どちらもない食い違いが 1 件でもあると、ガイド全体の `actions`・`changes` の `action`・判断図の結果が保留になる。機能名を書けばその機能だけ、対象外は保留にしない。件数と巻末の節はいずれも出る。
- `flow` の各手順には任意の `group`（業務区分の入れ子。外側から順の文字列配列、1〜4 段）を付けられる。`group` は出力に渡る自由記述なので、実装詳細を書かない。
- `flow` は番号付き手順リストと SVG 図として出る。30 件を超えるなど配置できないと `generate` は「図の配置に失敗」で終了コード 1 になり、成果物を作らない。
- `evidence.version` は `target`（既定）か `baseline`。`target` の根拠の `commit` は対象版、`baseline` は比較元と一致する。機能・矛盾の主張は対象版の根拠だけを参照できる。
- `baseline` と `changes` は両方あるか両方ないかのどちらか。`added` は対象版の根拠のみ、`removed` は比較元の根拠のみ、`changed` は両方、`unchanged` はどちらでもよい。同じ機能の変更点を利用者別に書く場合も、`status` は 1 種類に揃える。現行の機能に `removed` は指定できない。削除後に同名の機能を提案する場合は、`features` の提供状況を `proposed` にする。
- `who`・`summary`・`action` は、人・エージェントが影響を調べて書く。コード差分やコミットメッセージだけで影響を断定しない。出力先は `<対象版>-vs-<比較元>-<audience>` になる。
- `operations` は利用者が画面と照合する公開操作名で、`evidence.symbol` は根拠としての内部コードシンボル。別の項目であり、`public` では `evidence` 全体が出力に渡らない。公開操作名にコードのシンボル名を書かない。
- `public` の自由記述に、パス・シンボル・コミット ID・ADR／issue 番号・ブランチ名などの実装詳細を書かない。走査の範囲と限界は [wiki 形式](wiki.md)の「保証の範囲」。

- `decision` は機能ごとの任意の判断図（木）。`start` は始点の ID。各ノードは `question` と `options`（`label`・`next`）か `result`（読者が取るべき対応）のどちらかで、`question` と `result` は対象版の根拠を引く主張。始点からすべてのノードに到達し、すべての経路が結果で終わる。`validate` は循環、合流（複数の選択肢が同じノードへ進む形）、同じ質問内の `label` の重複、ノード 21 個以上・深さ 7 段以上・選択肢 6 件以上を拒否する。
  - 始点がない、ノード ID の重複、存在しない `next`、選択肢のない質問（結果で終わらない経路）
  - 同じ質問の中で、機能名と同じ規則で空白を揃えると `label` が重複する選択肢。別の質問では同じ文言を使える。
  - 循環、始点から到達できないノード、複数の選択肢から参照されるノード（判断図は木）
  - 規模の超過: ノードは 20 個まで、質問の深さは 6 段まで、1 つの質問の選択肢は 5 件まで（定数 `DECISION`）
- 推測・未確認だけの主張が 1 件でもある判断図は図ごと外れ、その主張は巻末へ回る。食い違いで保留中の機能の結果は「必要な対応は確定していません」になる。`label` と主張の文章は `public` の検査と文書規則の対象。

- `flowCaption`・`statesCaption`・`decisionCaption`・`storiesCaption` は、図の主張を 1 文で書く図のキャプション。図の下に作成者の文を出す。未確認の手順・遷移・ストーリーを除いた図では、残った内容から説明文を自動生成する。判断結果が保留のときは、説明文にも保留の案内を出す。`writingRules: "2"` では、図がある機能・ストーリーごとに必須で、句点で終わる 1 文でなければ `validate` がエラーにする。
- `overview` は、冒頭の「このガイドでわかること」。3 行まで（超えると常にエラー）。`writingRules: "2"` では 1 行以上が必須。

- `proposal`（機能の任意項目）は提案区分。提供状況が `proposed` の機能だけが `proposed` にでき、その機能を `current` にはできない。
- `examples`（任意）は代表例。`document` 形式の受入条件になる。`feature` は `features` にある機能名で、`evidence` は対象版の根拠を 1 件以上引く。引く根拠がすべて `code-verified` か `approved-decision` の代表例だけが受入条件に出る（推測や未確認が 1 件でも混ざるものは出さない）。コードと業務判断の食い違いがある機能では、代表例から受入条件を確定しない。根拠が不足した代表例は巻末の「確認できていない事項」に残し、食い違いがあれば期待する結果を「保留中・未確認」とする。提案の機能に付けた代表例は、受入条件にも巻末にも出ない。`document` は `"writingRules": "2"` のモデルだけを受け付ける。`title` は「〜とき」に続けて読める文で書き、`document` は「`title`とき、`expected`」の形で出す。`wiki` は `examples`・`id`・`category`・`audience` を出力に使わない。

## 読者の問いから図を選ぶ

`wiki` と `document` では、まず読者が図を見て答えたい問いを一つ決める。次に、その答えを対象版の根拠で確かめ、必要な情報だけを示す図を選ぶ。

| 読者の問い                       | 選ぶ図                      | 根拠で確かめること                                      |
| -------------------------------- | --------------------------- | ------------------------------------------------------- |
| 何をどの順に行うか               | 通常の流れ図                | `flow` の手順と順序                                     |
| どこから別の業務区分に入るか     | 区分付きの流れ図            | `group` の境界と入れ子                                  |
| 次に誰が担当するか               | スイムレーン図              | 各手順の `actor` と担当の交代                           |
| 何を受け取り、何を次に渡すか     | 工程図                      | `actor` と、前の `output` から次の `input` へのつながり |
| 誰が誰に何をどの順で送るか       | シーケンス図                | 各送信の `from`、`to`、送信内容と順序                   |
| 条件に応じてどの対応を取るか     | 判断図                      | `decision` の質問・選択肢と各経路の結果                 |
| どの操作で状態がどう変わるか     | 状態遷移図                  | `states` の初期状態・操作と遷移先                       |
| 誰が何のために複数の機能を使うか | ストーリー図（`wiki` のみ） | `stories` の利用者・目的と現行機能の対応                |

同じ申請でも、担当の交代を追うならスイムレーン図、申請書が承認結果に変わる過程を追うなら工程図、申請と返信の順序を追うならシーケンス図を選ぶ。候補が競合したら、主な問いに答える流れ図を一つに絞り、選んだ理由を完了報告に一文で添える。判断図と状態遷移図は、手順だけでは答えられない別の問いがあるときに加える。

担当や受け渡しを全手順で確認できなければ、通常の流れ図に戻す。未確認の手順もモデルに残す。確認済みの手順の間に未確認の手順があると、生成時に流れ図を省き、一覧でその位置を示す。

## 担当と受け渡しを示す流れ図

`wiki` と `document` は、`features[].flow` に次のいずれかを指定すると、通常の流れ図を対応する図に切り替える。1 機能では全手順を同じ形式に揃える。`group` とは併用しない。手順は配列の順に読み、担当や成果物も同じ手順の `evidence` で確かめる。担当を業務区分から推測しない。確認できない場合は追加項目を省き、通常の形式で未確認の手順とその根拠を残す。

担当者名（`actor`・`from`・`to`）は前後の空白を除き、名前の途中にある半角スペース・タブ・改行（CR・LF）・改ページ（FF）の連なりを半角スペース 1 つに揃える。表記を揃えた結果、同じ担当なら同じ列にまとめる。送信元と宛先が同じなら拒否する。

- **スイムレーン図**は各手順に `actor` を付ける。同じ担当に作業が戻るときは同じ表記を使う。
- **工程図**は各手順に `actor`、`input`、`output` を付ける。入力と出力には成果物を特定できる公開名を使う。次の入力は直前の出力と一致させる。下の例では申請書を受け渡す。
- **シーケンス図**は各手順に異なる送信元 `from` と宛先 `to` を付ける。`text` は送信内容を表す。返信は確認したものだけを別の手順にする。例えば `{"from":"受付窓口","to":"申請者","text":"受付番号を返す。","evidence":["E1"]}` を使う。

```json
[
  {
    "actor": "申請者",
    "input": "原票",
    "output": "申請書",
    "text": "申請書を作る。",
    "evidence": ["E1"]
  },
  {
    "actor": "承認者",
    "input": "申請書",
    "output": "承認結果",
    "text": "内容を確認する。",
    "evidence": ["E2"]
  }
]
```

この配列から両方の手順の `input` と `output` を外すとスイムレーン図になる。どの形式でも手順リストと図は同じ入力から生成する。`writingRules` が `"2"` のときは `flowCaption` に図が伝えることを 1 文で書く。未確認の手順を示す注意書きは番号に含めず、確認済みの手順だけを本文と図で 1 から順に数える。途中に未確認の手順があれば図を出さない。
