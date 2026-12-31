# Liquid 02 — Canvas 2D Spring-Wave Boundary

1D バネ-ダンパー列（フックの法則 + 隣接伝播）で描く、軽量な Canvas 2D 液体境界面サンプルです。`kohaku.minoruonda.com` のような紅白の有機的な境界線と中央オーブのくびれ、ポインタ通過時の波紋・飛沫を再現しています。

## 特徴
- 依存ゼロ・数 KB の純 Canvas 2D 実装で 60fps 動作
- 境界線を横切るスワイプで波立ち＋飛沫が飛び、クリックやボタンで勢力バランスが傾く
- 紅白 / Splatoon Ink / Ocean の 3 テーマ、ばね硬さ・粘性・傾きをリアルタイム調整可能
