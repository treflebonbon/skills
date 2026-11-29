---
status: accepted
---

# macOS 15 は Python の起動経路に据え置き、Bun 移行を Linux／WSL2 で完了させる

macOS 15 では、準備所有の全子孫を5秒以内に終了させる方式が、ADR 0003 の制約のもとで見つかっていない。そのため #33・#82・#40 が止まっていた。2026-11-30 の設計対話で、macOS 15 を**据え置き範囲**とし、現行の Python の起動経路のまま利用を保つことにした。Bun 移行の**必要範囲**は Linux／WSL2 とする。保証を弱める案、待つ案、macOS 15 を外す案より、確定済みの終了保証と対応 OS を崩さずに後続を進められることを優先した。この ADR は、ADR 0003 の「macOS 15 を含む必要範囲」という記述を上書きする。macOS の方式の候補と制約は ADR 0003 のまま有効とする。 [ADR 0003](0003-os-specific-preparation-containment.md) · [#156](https://github.com/treflebonbon/skills/issues/156)

## 分担

- #33 は、#121 と #148 の実証で Linux／WSL2 分を完了とする。#82 の Linux／WSL2 部分は #146 で満たされた。両者の macOS 部分は #156 が引き継ぐ。
- #40 では、`codex-reviewer` の公開入口が OS で振り分ける。Linux／WSL2 は Bun と launcher、macOS は現行の Python を使う。Linux で launcher が未準備または不一致の場合、Python には戻らず、準備手順を案内して停止する。launcher は raw と reviewer で共用し、名前は raw を含まない汎用名に変える。旧名の shim は作らない。
- 旧 Python の reviewer と Git context は macOS 専用として残し、撤去は #156 で行う。#29 は #156 が完了するまで未完了とする。

## 検討した案

macOS では終了保証を process group に狭める案がある。現行の Python 経路は準備用の子 process を持たず、離脱した子孫も回収しないため、利用者から見た後退はない。それでも ADR 0003 が除外した変更なので、この対話では採用しなかった。#156 で人が判断する事項として残す。
