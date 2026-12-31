# Liquid 05 — WebGL2 Navier-Stokes Fluid Simulation

WebGL2 浮動小数点 FBO を使った 2D 非圧縮性 Navier-Stokes 流体シミュレーション（移流・渦度閉じ込め・発散・ヤコビ圧力反復・勾配減算）のサンプルです。

## 特徴
- ポインタの動きに応じてリアルタイムに渦や流れが発生し、インクが滑らかに混ざり合う
- 渦の強さ（Curl）・色の持続（Persistence）・液面のツヤ（Gloss）・4 パレットをリアルタイム調整可能
- 依存パッケージなし、純 WebGL2 シェーダーのみで 60fps 動作
