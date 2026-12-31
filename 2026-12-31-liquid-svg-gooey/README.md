# Liquid 01 — SVG Gooey Filter

SVG の `feGaussianBlur` + `feColorMatrix` によるアルファ閾値処理（Gooey Effect）を使った、WebGL なしの純 DOM / CSS / SVG 液体表現サンプルです。

## 特徴
- DOM 要素やボタン自体を液体のように融合させられる（下部ドックのボタンも Gooey フィルタ適用済み）
- ポインタ追従・クリックでの飛沫生成・重力切り替え・ぼかし（粘性）とコントラスト（輪郭）のリアルタイム調整
- 依存パッケージなし、静的ファイルのみで動作
