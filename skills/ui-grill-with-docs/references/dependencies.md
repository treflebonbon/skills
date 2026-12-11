# 依存関係と供給元

聞き取りと domain model の記録手順では、第三者の `grilling` と `domain-modeling` skills を使います。聞き取りを始める前に公式配布元から導入してください。`codebase-design` は module interface や seam の議論に進んだ場合だけ必要です。これらの skill はこの package に含めず、fork もしません。

現在記録されている upstream の配布元は [`mattpocock/skills` の commit `49dd158d1076134a641b33efb035946536778336`](https://github.com/mattpocock/skills/tree/49dd158d1076134a641b33efb035946536778336) です。この commit は別配布の skill の source を特定するもので、導入やコピーを行うものではありません。利用する runtime の公式導入経路を使ってください。

sheet の生成には Bun 1.4.4 以上が必要です。package の `lib/bun/run` が検査し、導入済みの Bun で `scripts/sheet.ts` を実行します。Python と追加 install は不要です。

生成した sheet を browser で開くときは、runtime が提供する内部 browser を先に使い、使えなければ別途導入した `playwright-cli`、どちらも使えなければ file link だけを渡します。実機で開く手順を確認した内部 browser は Orca の browser CLI（`orca-cli` skill）だけです。Claude Desktop と ChatGPT Desktop の内部 browser は、実環境で確認できるまで手順を持ちません。単体で動作する HTML を作成し、file link を利用者に渡すだけなら、どの browser も不要です。browser 表示ができない場合は、file link を示して、sheet から回答を貼り付けられることを説明してください。

図の TikZ 変換だけが `lualatex`（`luatexja` と日本語フォントを含む TeX Live）と `pdftocairo`（poppler）を使います。どちらも任意で、なければ変換スクリプトが終了コード 2 を返し、手書き SVG で描きます。TeX は OS の公式配布方法で導入します。この package は導入しません。

template、埋め込み回答 script は [`assets/round.html`](../assets/round.html)、round の例は [`examples/round.json`](../examples/round.json) にあります。HTML は network resource を使わず、build step も必要ありません。各 session の sheet は、導入済み plugin の外にある task 所有の scratch 配下へ書き込みます。

質問カードの構成と図は [`mathbullet/skills` の `d-cards`](https://github.com/mathbullet/skills/tree/main/plugins/d-cards)（MIT License）を設計の参考にしました。コードはコピーしていません。

sheet の browser 検査（`scripts/test-browser.mjs`）は、固定した Playwright（`package-lock.json`）を plugin の外の一時 directory へ導入して Chromium を実行します。開発・CI 用で、利用者の実行には不要です。

file URL の代わりに loopback HTTP で表示する経路だけ、package の `bin/serve-local` と Bash・Bun 1.4.4 以上が必要です。専用 document root を渡し、起動 JSON の URL を使います。Python と追加 install は不要です。[共用 CLI](../../../docs/shared-cli.md)と[配信の移行記録](../../../docs/bun-loopback-proof.md)を参照してください。
