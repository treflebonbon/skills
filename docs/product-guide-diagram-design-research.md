# diagram-design 全54種類の比較と product-guide への採用候補

調査日　2026-12-19

**調査後の実装状況（2026-12-20）**　試作候補の 47（既存テストが紐付いていない現行ルールの一覧）と 02（現行と改善案の構成差分）は [Studio](../skills/product-guide/studio/src/app.jsx) に実装した。[ブラウザテスト](../skills/product-guide/studio/tests/browser-real-content.mjs)で両方の表示を確認できる。09（スイムレーン図）を含む[担当・受け渡しの図](../skills/product-guide/references/model.md#担当と受け渡しを示す流れ図)と、[Studio の業務図](../skills/product-guide/studio/references/model.md)も追加した。以下は調査時点の評価を残している。

## 結論

**最初に試すのは、studio で既存テストが紐づいていない現行ルールを一覧にすること（47）**。次は、現状と改善案で接続が変わった箇所を比較すること（02）。どちらも現行モデルの参照を辿れる。wiki と document では、今ある図の選び方を明確にする。次に新しい入力を検討するなら、担当の引き渡しを扱うスイムレーン（09）を優先する。

| 判断 | 件数 | 公式ギャラリー番号と扱い |
| --- | ---: | --- |
| 既存機能を再利用 | 7 | 01・04・06・14・15・41・49。既存の図で答えられる範囲に限る |
| 試作を推奨 | 2 | 47・02。studio で不足している比較を補う |
| 条件付き | 11 | 05・08・09・17・30・32・34・39・43・45・48。事実を確認できる項目や利用場面が揃ったときに再評価する |
| 対象外 | 34 | 計測、工程管理、物理設計など別の資料が主になるか、既存の一覧で用が足りる |

件数は比較元の図種で数えた。例えば 04 と 15 は同じ判断図を指す。7 件の再利用に 7 個の描画処理は要らない。

## 比較の根拠

[公式 README の54種類](https://github.com/cathrynlavery/diagram-design#what-it-makes)と[公式の図種選択表](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/SKILL.md#L74-L136)（版 2.6）を照合し、[公開ギャラリー](https://cathrynlavery.github.io/diagram-design/)の 01〜54 を番号に使った。名前は選択表に合わせた。例えばギャラリーの State は State machine、README の Loop / flywheel は Loop に対応する。英字付きの作例、配色、アニメーションは別の図種に数えない。リンク先の main とギャラリーは更新され得る。

全件の用途は選択表と README で確認した。個別の設計資料は[構成差分](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-architecture-delta.md)、[スイムレーン](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-swimlane.md)、[工程と受け渡し](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-process.md)など、取得できたものを補足に使った。全54種類の個別資料や作例の描画を検証したわけではない。

選択表が勧める「簡単な表で伝わるなら表を使う」「一つの図で主に伝える関係を一つに絞る」「複雑なら概要と詳細に分ける」を判断に使った。以下の優先順位、形式への適合、必要な入力、実装方法と検査は、当リポジトリに対する評価である。

- **wiki** は操作、分岐、状態、利用者の目的を説明する。[モデル](../skills/product-guide/references/model.md)と[描画処理](../skills/product-guide/scripts/product-guide.ts#L1412-L1418)の図種は `flow`・`story`・`states`・`decision`。入れ子は `flow` の一形式。ストーリー図は利用者と機能を目的で結ぶので、そのまま維持する。
- **document** は現行の機能と受入条件を示す。[出力契約](../skills/product-guide/references/document.md)では、根拠を満たす代表例だけが受入条件になる。提案は巻末の平文に限る。[本文](../skills/product-guide/scripts/product-guide.ts#L2101-L2142)には通常の流れ、状態遷移、判断の図が入る。
- **studio** は[モデルと検証記録](../skills/product-guide/studio/references/model.md)を使ったレビューに向く。モジュールの調査は[対象業務と直接の依存先](../skills/product-guide/studio/references/architecture-scope.md)に限り、走査結果の推論とコードで確認した関係を区別する。[共通コア](../skills/product-guide/references/core.md)への[射影](adr/0012-common-core-design-and-shared-esm-runtime.md)で、3 形式の入力が相互変換できるとは限らない。

## 先に試す2件と採用条件

### 1. 47 要件追跡を、現行ルールの確認に絞る

[検証の関係図](../skills/product-guide/studio/src/model.mjs#L1123-L1195)は、ユーザーストーリーから業務ルール、既存テスト、検証候補へ辿れる。[検証画面](../skills/product-guide/studio/src/app.jsx#L432-L499)では各ルールを開くと関連要素や代表例、テストの件数も読める。現在の「未分類」はストーリーから参照されていないルールなどを含む。「孤立の疑い」はルールを守らないテストを指す。このどちらも、調べたい「既存テストの紐付けがない現行ルール」とは条件が違う。

**試作案**　既存の検証画面の先頭に、該当する現行ルールだけを「ルール・対象要素・検証候補」の3列で出す。対象要素は `rules.targets` から同じビューで引き、既存の詳細へ移動できるようにする。対象が削除した要素の記録にしかない場合も区別する。[検証記録の契約](../skills/product-guide/studio/references/model.md#verification-schemaversion-4-and-5)に従い、`existingTests[].rules` にルール ID が登場するかで判定する。候補や代表例は既存テストに数えない。入力に紐付けがないことから、実際のテストの不存在や失敗を断定しない。

| 試験入力 | 期待する結果 |
| --- | --- |
| [既存のテスト用データ](../skills/product-guide/studio/tests/relation-diagram.test.mjs#L52-L81)の r1 と r2 | r2 だけを掲載。r1 の2件は読んだだけで、合格とは表示しない |
| r2 にストーリーと追加候補だけを紐づける | r2 は残る。候補があっても既存テストは0件 |
| 改善案のルール、ルールを参照しないテスト、ひとつのテストが守る複数のルール | 改善案と孤立テストは別扱い。複数の現行ルールには各々の参照を反映 |

全ルールの詳細を順に開かず該当ルールと対象を正しく見つけられれば採用する。対象外の要件まで追跡できるとの印象を避けるため、見出しは「既存テストの紐付けがない現行ルール」とする。

### 2. 02 構成差分を、現状と改善案のレビューに使う

[構成差分の設計資料](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-architecture-delta.md)は二つの構成と変更一覧を対応させる。studio の `models.current` と `models.proposed` に同じ調査範囲の構成が揃い、同一概念の ID が維持されている場合に限り使う。[現行の比較処理](../skills/product-guide/studio/src/to-core.mjs#L15-L46)は配置を除いて同じ ID の内容を比べる。提案区分の判定と、構成が変わったかの判定は分ける。

**試作案**　まず「変更前・変更内容・変更案」の一覧で、要素の追加、除去、接続先変更を示す。複数の辺が変わって追いにくいときだけ、既存の2ビューで同じ要素を揃えて強調する。属性だけの変更は表に留める。比較対象が片側で未調査なら削除と断定しない。wiki の `baseline` と `target` による版比較や、編集履歴の `retired` はこの差分の代用にならない。[ADR 0011](adr/0011-unify-product-guide-formats-on-a-common-core.md)に従い、改善案が実装済みと読める表示を避ける。

**採用条件**　座標だけの移動と未変更コピーは構成差分0件。同じ辺の接続先だけを変えたときは付け替え1件。ID 対応がなければ名称の類似で結ばない。[上流の設計目安](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-architecture-delta.md#L15)は、両側を合わせて構成要素8件、関係10件、変更一覧8件まで。これを超える比較は業務範囲で分け、辺を間引かない。変更一覧から該当箇所を追えることを確かめ、一覧で足りればそこで止める。

## wiki と document での選び方

[手元の検証用モデル](verification-assets/product-guide/model.json)には、同じ業務の説明でも違う問いがある。次のように選べば、似た図を重ねずに済む。

| 読者が知りたいこと | 選ぶ表現 | 選ばない理由・境界 |
| --- | --- | --- |
| PR タイトルの検査は何を順に行うか | 49。区分のない手順を番号付きの流れ図で示す | [既存の手順枠](../skills/product-guide/scripts/product-guide.ts#L1351-L1362)が番号を付ける。別の Steps 図を加えると同じ順序が重複する |
| release PR の自動作成はどこから自動処理か | 14。開発者と自動処理の区分を囲む | 「自動処理」は担当者の識別子ではない。09 は各手順の担当が明示され、同じ担当に戻る流れが意味を持つ場合に試す |
| PR タイトルと変更内容で版の扱いはどう変わるか | 04 と 15。質問と回答を一つの判断図にする | 判断の行き先を通常手順から推測しない |
| release PR の受入で何の状態が変わるか | 06。遷移表を併記する | 状態に戻ることだけでは、13 の強化や蓄積を説明できない |

09 の次に判断するのは、**渡す物**が重要な 30 と、**送受信の順序**が重要な 05。どちらも担当だけでは不足する。39 の体験や 43 のリリース境界も、[ストーリー図](../skills/product-guide/scripts/product-guide.ts#L1731-L1795)の機能の並びからは得られない。

## 54種類の比較表

形式欄は左から **wiki・document・studio**。主は主な用途、副は補助的に使う場面あり、－は推奨しない。条件付きの場合は条件を満たした後の適合を示す。リンクは公式選択表にある各図種の設計資料。検査欄は機械で照合できる候補で、意味や根拠の妥当性は人が確認する。

### 描画方法と読みやすさの見積もり

下表の「配置」を各図種に対応させた。実装負担は既存処理の再利用を小、既存データの集計や配置の調整を中、新しい座標計算を大とした。対象外の行は実現する場合の見積もりに限る。

| 配置 | 手段と負担 | 日本語 | 狭い画面 | 印刷 |
| --- | --- | --- | --- | --- |
| 縦 | Dagre で上から下。既存手順は小、日付列追加は中 | 枠内で折り返す | 縦読み向き | 手順の途中で切らない |
| 枠 | ELK で包含。既存の入れ子は小、層の配置は中 | 外枠名と本文を分ける | 深さごとに余白を調整 | 外枠と見出しの分離に注意 |
| 分岐 | ELK で分岐と遷移。既存は小、別の木は中 | 長い辺ラベルに注意 | 一覧・遷移表を併記 | 横幅を超す枝は分割 |
| 編集 | studio の React Flow を再利用。閲覧は小、比較は中 | 要素名を省略しない | 拡大と一覧で補う | 表や文章を併用。画面の縮小印刷は不向き |
| 表 | HTML の表・一覧。小〜中 | 列見出しを明記 | 1件ずつ縦に並べる | 見出しを反復し行の分断を避ける |
| 横 | 固定列・時間軸が必要。表なら中、専用 SVG は大 | 担当名と操作文を分離 | 横に広がるため順序付き一覧を添える | 段階別に分割し見出しを繰り返す |
| 網 | ELK の有向グラフを基に調整。中〜大 | 辺とラベルの競合が多い | 部分図が必要 | 範囲別に分割 |
| 量 | 尺度・面積・集合に応じた専用 SVG。大 | 軸と単位の余白が必要 | 数値表を併記 | 色に依存せず値を併記 |
| 立体 | 投影と隠れの計算を伴う専用 SVG。大 | 引き出し線が必要 | 縮小に弱い | 注釈と対象の分離に注意 |

### 既存機能を再利用する7件

| 番号 | 公式図種 | 形式 | 配置 | 読者の疑問 | 使える情報・不足する情報と判断理由 | 検査項目 |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | [Architecture](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-architecture.md) | － / － / 主 | 編集 | 構成要素はどうつながるか | MODULE と EXTERNAL の近傍に限定。運用環境の全体図には広げない | 調査起点からの距離・辺の根拠 |
| 04 | [Flowchart](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-flowchart.md) | 主 / 主 / 副 | 分岐 | どの条件ならどの対応を選ぶか | decision の質問・選択肢・結果を使う。合流やループを含む一般形は対象外 | 始点・到達性・選択肢と結果の一致 |
| 06 | [State machine](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-state.md) | 主 / 主 / 副 | 分岐 | ある操作でどの状態に変わるか | states の初期状態と操作付き遷移を使う。独立したガード条件は補わない | 自己遷移・逆向き・同じ端点の複数操作 |
| 14 | [Nested](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-nested.md) | 主 / 主 / － | 枠 | どこまでが一つの業務区分か | flow の連続した group の範囲を囲む。同名区分への再入は別枠 | 包含・手順順・深さ上限 |
| 15 | [Tree](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-tree.md) | 主 / 主 / － | 分岐 | この回答の先には何があるか | decision の親子関係に限定。04 と同じ図を使い、分類木は自動生成しない | 根は一つ・子の親は一つ・循環なし |
| 41 | [Dependency graph](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-dependency.md) | － / － / 主 | 編集 | どのモジュールが何に依存するか | 01 と同じ近傍の有向辺を読む。共有先を複製せず、範囲外の閉路は判断しない | 向き・共有先・観測した閉路 |
| 49 | [Steps](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-steps.md) | 主 / 主 / － | 縦 | 次に何をすればよいか | 区分なしの flow に既存の番号と手順文を使う。装飾用アイコンは不要 | 手順数・番号・文章と順序の一致 |

### 試作を推奨する2件

| 番号 | 公式図種 | 形式 | 配置 | 読者の疑問 | 使える情報・不足する情報と判断理由 | 検査項目 |
| --- | --- | --- | --- | --- | --- | --- |
| 02 | [Architecture delta](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-architecture-delta.md) | － / － / 主 | 編集 | 改善案で接続がどう変わるか | 同じ範囲の current と proposed を ID で対応付ける。配置だけの移動を除く | 追加・削除・接続先変更と差分一覧の一致 |
| 47 | [Requirement traceability](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-requirement-traceability.md) | － / － / 主 | 表 | どの業務ルールに既存テストの紐付けがないか | 既存の検証図に rules.targets とテストの対応状況を添える。完全な要件台帳は範囲外 | 実行結果と候補の分離・未紐付け件数 |

### 条件付きの11件

| 番号 | 公式図種 | 形式 | 配置 | 読者の疑問 | 使える情報・不足する情報と判断理由 | 検査項目 |
| --- | --- | --- | --- | --- | --- | --- |
| 05 | [Sequence](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-sequence.md) | － / 副 / 主 | 横 | 誰が誰に何をどの順で送るか | 送信元・宛先・メッセージ・順序を追加。通常の辺から返信を補わない | 端点と順序、応答の対応 |
| 08 | [Timeline](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-timeline.md) | 主 / 副 / － | 縦 | 各変更はいつ有効になったか | 変更ごとの発効日が必要。confirmedOn は版を確認した日 | 日付順・同日・日付不明 |
| 09 | [Swimlane](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-swimlane.md) | 主 / 主 / 副 | 横 | どこで誰に作業を渡すか | 手順ごとの担当と引き渡しを明示。group の文字列で担当を決めない | 一手順一配置・担当に戻る経路 |
| 17 | [Layer stack](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-layers.md) | － / － / 主 | 枠 | 業務・関数・モジュールをどう辿るか | 種類と drillInto を使える場合に限定。層間参照は任意で実行順を表さない | 同一ビュー・参照先の層 |
| 30 | [Process](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-process.md) | 副 / 主 / 主 | 横 | 誰が何を受け取り何を渡すか | 09 の担当に加えて入出力の識別子が必要。成果物が論点のときだけ選ぶ | 前工程の出力と次工程の入力 |
| 32 | [Data flow](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-data-flow.md) | － / 副 / 主 | 網 | 誰がデータを加工・公開・利用するか | データの識別子、変換、担当が必要。import の向きは流通方向を保証しない | 入力元から利用先の経路 |
| 34 | [DP security matrix](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-dp-security-matrix.md) | 副 / 主 / 副 | 表 | 誰がどの対象を操作できるか | 役割・対象・操作・許可判断の明示が前提。利用者区分から権限を付けない | 許可・拒否・不明の分離 |
| 39 | [User journey](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-journey.md) | 主 / 副 / 副 | 横 | 利用者はどの段階でつまずくか | 段階順・行動・観察した体験が必要。stories の機能列から順序や感情を補わない | 段階と観察根拠の対応 |
| 43 | [Story map](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-story-map.md) | － / 副 / 主 | 表 | どの活動をどのリリースに含めるか | 活動順とリリース境界が必要。userStories と rules の関連だけでは割り当てられない | 各項目の活動と版 |
| 45 | [Service blueprint](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-service-blueprint.md) | － / 副 / 主 | 横 | 利用者に見える操作を裏側で何が支えるか | 段階・可視境界・裏方作業の対応が必要。公開区分とは別の境界 | 境界の両側と引き渡し |
| 48 | [Event modeling](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-event-modeling.md) | － / － / 主 | 横 | どの操作が何を起こし何が読めるか | COMMAND・EVENT・READ_MODEL に明示的な段階順と因果が必要。画面座標に頼らない | 各段階・因果の向き・参照先 |

### 現時点で対象外の34件

| 番号 | 公式図種 | 形式 | 配置 | 読者の疑問 | 使える情報・不足する情報と判断理由 | 検査項目 |
| --- | --- | --- | --- | --- | --- | --- |
| 03 | [IT current-state](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-it-state.md) | － / － / － | 横 | 部門別にどの旧システムが残るか | 部門・業務段階別のシステム台帳が必要。近傍調査では全社を覆えない | 台帳との網羅性 |
| 07 | [ER / data model](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-er.md) | － / － / － | 網 | どの実体が何件ずつ関連するか | 属性・キー・多重度が必要。業務の集約だけから復元できない | キー参照・多重度 |
| 10 | [Quadrant](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-quadrant.md) | － / － / － | 量 | 二つの評価軸で何を優先するか | 軸・評価値・境界の合意が必要。提供状況に優先度はない | 尺度と象限境界 |
| 11 | [Radar / Spider](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-radar.md) | － / － / － | 量 | 複数案の強みは何か | 共通の指標と正規化規則が必要。根拠区分に点数を付けない | 尺度・向き・欠測 |
| 12 | [Polar chart](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-polar.md) | － / － / － | 量 | どの周期に値が偏るか | 周期と区間ごとの計測値がない。業務の繰り返しから量は出ない | 周期の端・半径の尺度 |
| 13 | [Loop](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-loop.md) | － / － / － | 網 | 繰り返すと何が蓄積するか | 蓄積と強化の因果が必要。戻り操作は状態遷移で足りる | 閉路と蓄積の根拠 |
| 16 | [Org chart](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-org-chart.md) | － / － / － | 分岐 | 誰の責任でどこへ上申するか | 指揮系統と責任範囲が必要。stories.who には所属関係がない | 上位者・循環・兼務 |
| 18 | [Exploded axonometric](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-exploded.md) | － / － / － | 立体 | 一つの物はどの部品から成るか | 部品形状・分解方向が必要。論理構成には包含で足りる | 投影・重なり |
| 19 | [Axonometric plan](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-axonometric-plan.md) | － / － / － | 立体 | 施設の中でどこに何があるか | 平面座標・寸法が必要。編集画面の座標を流用できない | 縮尺・境界 |
| 20 | [Venn](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-venn.md) | － / － / － | 量 | 二つの集合の共通項は何か | 利用者と機能の対応はストーリー図で読める。未記載の所属は不明 | 積集合と差集合 |
| 21 | [Pyramid / funnel](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-pyramid.md) | － / － / － | 量 | 何段階でどれだけ減るか | 順位の定義か同一母集団の段階別件数が必要。手順数は通過数を示さない | 段階順・分母 |
| 22 | [Bar chart](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-bar.md) | － / － / － | 量 | どの分類が多いか | 登録数は集計できても利用量は不明。少数の件数は見出しで足りる | 単位・ゼロ基準 |
| 23 | [Waterfall](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-waterfall.md) | － / － / － | 量 | 何の増減が最終値に効いたか | 開始値・符号付き寄与・終了値が必要。変更一覧には寄与量がない | 開始値と増減の和 |
| 24 | [Treemap](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-treemap.md) | － / － / － | 量 | 全体の何割を各部分が占めるか | 加算できる階層別の量が必要。機能の重複参照は二重計上を招く | 親子の総和・面積 |
| 25 | [Heatmap](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-heatmap.md) | － / － / － | 表 | どの組み合わせに値が集中するか | 共通尺度がない。検証結果や未検討を濃淡の強弱に置き換えない | 欠測とゼロ・値の併記 |
| 26 | [Line chart](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-line.md) | － / － / － | 量 | 値は時系列でどう推移したか | 時点別の同一指標が必要。二版の変更記述だけでは値がない | 時系列・欠測区間 |
| 27 | [Gantt](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-gantt.md) | － / － / － | 横 | 作業期間はどう重なるか | 開始・終了と作業計画が必要。提案に納期を与えない | 期間と依存順 |
| 28 | [Scatter plot](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-scatter.md) | － / － / － | 量 | 二変数の関係や外れ値は何か | 対になった観測値・単位がない。機能の記述は標本にならない | 対の欠落・軸範囲 |
| 29 | [High-Level](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-high-level.md) | － / － / － | 網 | データ基盤がどの実行環境で動くか | 取り込みから分析までの基盤とクラスタ配置が必要。全体要約には使わない | 配置先と経路 |
| 31 | [Medallion](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-medallion.md) | － / － / － | 枠 | データ品質とアクセス方針は層ごとにどう違うか | 同じデータの加工段階・品質・権限がない。業務区分と別の意味 | 各層の品質条件 |
| 33 | [DP integration](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-dp-integration.md) | － / － / － | 網 | どのシステムがデータ基盤に接続するか | 供給元・基盤・利用先の接続台帳が必要。業務の近傍だけでは不足 | 接続先・方向 |
| 35 | [Sankey](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-sankey.md) | － / － / － | 量 | 分岐後に量がどこへ流れるか | 辺ごとの流量・単位が必要。分岐数から比率は出せない | 流入出と損失の収支 |
| 36 | [Fishbone](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-fishbone.md) | － / － / － | 網 | 結果の原因候補は何か | 観測結果と原因仮説の調査が必要。例外や食い違いは原因と限らない | 分類・仮説と確定原因の区別 |
| 37 | [Wardley map](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-wardley.md) | － / － / － | 量 | 何を自作し何を購入するか | 価値連鎖と成熟度の評価が必要。依存の深さでは判断できない | 進化軸と依存関係 |
| 38 | [Kanban](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-kanban.md) | － / － / － | 表 | いま何が作業中で滞っているか | 作業項目・仕掛かり上限・阻害要因が必要。状態定義は案件台帳にならない | 列別件数・上限 |
| 40 | [Deployment](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-deployment.md) | － / － / － | 網 | どのホストでどの成果物が動くか | ゾーン・配置先・複製数・ポートがない。依存から配置を推定できない | 配置先と実体の参照 |
| 42 | [UML class](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-uml-class.md) | － / － / － | 網 | クラスの操作や継承関係は何か | メンバー・継承・合成の型情報が必要。関数の制御フローにはない | 型参照と継承方向 |
| 44 | [Database schema](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-db-schema.md) | － / － / － | 網 | 物理テーブルにどんな制約があるか | 列型・索引・外部キーには DDL が必要。業務ルールから復元しない | 列・制約・参照整合 |
| 46 | [SBGN](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-sbgn.md) | － / － / － | 網 | 分子と反応がどう関係するか | 生物学の実体・反応・専用記法が対象領域にない | 節点種別と接続規則 |
| 50 | [Unit Grid](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-unit-grid.md) | － / － / － | 量 | 100 単位のうち何単位を占めるか | 分母と換算規則が必要。未調査を含むモデルから達成率を出さない | 総数・丸め |
| 51 | [Schedule network](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-schedule-network.md) | － / － / － | 網 | どの作業が最短完了日を決めるか | 先行関係と所要時間が必要。通常手順は工程計画を表さない | 閉路なし・余裕時間 |
| 52 | [Git graph](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-git-graph.md) | － / － / － | 網 | どのブランチで合流したか | 親コミット列と参照が必要。調査対象の版 ID だけでは履歴にならない | 親参照・合流点 |
| 53 | [Packet structure](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-packet-structure.md) | － / － / － | 横 | どのビットが何を表すか | オフセットとビット幅が必要。業務データの項目名だけでは決められない | 重複・隙間・総ビット長 |
| 54 | [Procedure chart](https://github.com/cathrynlavery/diagram-design/blob/main/skills/diagram-design/references/type-procedure-chart.md) | － / － / － | 横 | 書類はどこで検査・滞留・保管されるか | 帳票・待機・検査・保管と専用記号が必要。担当の交代だけなら 09 で足りる | 記号と処理の対応 |

## 採用時に守ることと検証範囲

- **出力の境界**　[ADR 0010](adr/0010-product-guide-svg-only-and-no-evidence-display.md)と[ADR 0011](adr/0011-unify-product-guide-formats-on-a-common-core.md)に従い、wiki と document の図は生成時に配置したインライン SVG とし、外部通信や閲覧時のスクリプトを加えない。[上流のフォント設定](https://github.com/cathrynlavery/diagram-design#offline-fonts)は既定で外部通信を行うので、作例をそのまま埋め込まない。専用 SVG が必要な案は現行方針の再検討が前提。公開版と document は図のタイトルや読み上げ名も含めて内部の根拠情報を漏らさない。studio の検証記録をそのまま転記しない。
- **内容の一致**　図と併記する表や文章は同じ入力から作る。[現行の生成処理](../skills/product-guide/scripts/product-guide.ts#L1969-L2019)に合わせ、途中に未確認の手順があれば前後を直結しない。提案だけの通知メールを未確認事項に重ねず、未確認の送信時刻などは独立して残す。配置に失敗した場合と、情報不足で図を出せない場合を区別する。
- **表示**　[文書規則](../skills/product-guide/references/writing-rules.md#L48-L62)に沿って版 2 のキャプションは1文。9ノード超、枠の重なり、矢印の交差は生成時の警告として確認する。図のタイトルと読み上げ名を確認し、色以外でも状態を判別できるようにする。[既存の画面テスト](../tests/bun/product-guide.test.ts#L2677-L2722)を基に、320・375・1280 px と印刷で日本語の欠け、ページ全体の横あふれ、図内のキーボード操作、表との対応を確かめる。
- **今回の実行結果**　`node --test skills/product-guide/studio/tests/relation-diagram.test.mjs skills/product-guide/studio/tests/to-core.test.mjs` で[検証の関係図](../skills/product-guide/studio/tests/relation-diagram.test.mjs)と[共通コアへの射影](../skills/product-guide/studio/tests/to-core.test.mjs)の既存テスト15件が成功した。試作2件は設計提案であり、追加実装、利用者評価、ブラウザ・印刷での実測は今回の調査に含めていない。
