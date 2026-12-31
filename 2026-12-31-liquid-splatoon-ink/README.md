# Liquid 04 — Splatoon Glossy Ink Surface

WebGL2 ピンポン FBO に有機的なスプラットの高さマップを蓄積し、Sobel 法線算出・スペキュラハイライト・ウェットな揺らぎでスプラトゥーン風の艶やかな厚塗りインクを再現するサンプルです。

## 特徴
- Shooter / Roller / Bomb の 3 ブラシ + 2 チームの塗り合い（右クリックで相手色）とリアルタイム塗り面積バー
- 厚み（Height）・ツヤ（Gloss）・垂れ（Drip）・4 パレット（Pink/Lime, Orange/Cyan, Purple/Yellow, 紅白）をリアルタイム調整可能
- 通常の `RGBA8` テクスチャのみで動作するため幅広い環境で安定稼働
