# studio の共通コアの永続化

`studio` の文書から作る共通コアを、独立した文書として保存することはしない。

## Why this is out of scope

`studio` の JSON から共通コアを作る射影 `studioToCore`（`skills/product-guide/studio/src/to-core.mjs`）が既にある。永続化すると次が起きる。

- `studio` の schemaVersion を上げ、検証器・画面・5 つの生成物・既存の文書の移行をすべて作り直す。
- コアと `studio` の JSON が 2 か所に事実を持ち、同期が要る。これは #247 が終わらせた二重管理の再発である。
- `wiki` / `document` が `studio` の文書を読む場面は、今は存在しない。読み手に見える利点がない。

## 再検討の条件

`wiki` や `document` が `studio` の文書を読む必要が出たとき。その時点で、射影を入口にして永続化の要否を決める。

## Prior requests

- #255: "Decide whether to persist the common core for studio"
