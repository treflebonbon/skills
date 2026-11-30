---
status: accepted
---

# macOS 15 の準備子の終了保証を process group に狭め、Bun へ移行する

macOS 15 では、準備所有の全子孫を5秒以内に終了させる方式が、ADR 0003 の制約（下限を維持し、特権 monitor を追加しない）のもとで見つからなかった（[調査](../macos-preparation-containment-research.md)）。2026-11-30 の #156 の設計対話で、方式探索を打ち切り、macOS では終了保証を**準備子の process group** に狭めて Bun へ移行することにした。この ADR は、ADR 0003 の「全子孫の保証を group 内に狭める変更は含めない」と、ADR 0007 の「macOS 15 は Python に据え置く」を上書きする。[ADR 0003](0003-os-specific-preparation-containment.md) · [ADR 0007](0007-macos-retained-python-path.md) · [#156](https://github.com/treflebonbon/skills/issues/156)

## 決定

- macOS の launcher は、Linux と共用する portable な C launcher（`tests/fixtures/bun-exec-launcher.c`）を macOS 用にビルドして使う。準備子は guardian が作る専用の process group で動き、launcher が中断を受けるか単独で SIGKILL されると、guardian がその group を終了する。coalition、polling、特権 monitor は足さない。
- 現行の Python 経路は、親だけが SIGKILL されたとき準備子を終了させず、離脱した子孫も回収しない。macOS の保証はこれと同じ範囲にとどめる。利用者から見た後退はない。
- 保証するのは準備子の process group までで、setsid などで group を離脱した子孫は保証しない。この点が Linux／WSL2 の契約（ADR 0005）と異なる。
- macOS には sealed memfd がないので、cache の実行体は path で実行し、起動時に digest・所有者・mode を再検証する。検査と exec の間の TOCTOU が残るが、cache は利用者が信頼する入力とする。
- macOS 向けの検証は `ci.yml` の `macos-15` で行う。macOS では SIGINT と launcher 単独の SIGKILL での group 終了を測る。Linux 向けの離脱子孫と pidfd の5秒テストは macOS では skip と明示し、成功として扱わない。
- 方式探索は再開しない。macOS の下限引上げや特権 monitor の許可が別に決まった場合に限り、改めて検討する。

## 検討した案

- 方式が見つかるまで Python を据え置く案（ADR 0007）。#29 を完了できず、Python 依存が残り続けるため採らない。
- 候補（kqueue、coalition、audit session など）の実測を続ける案。無権限では成立する見込みがなく、runner の費用に見合わないため採らない。
