# 《星月转盘》P0 可扩展引擎与 15–20 分钟节奏验证报告

> 验证日期：2026-12-12  
> 运行环境：Node `v24.15.0` · TypeScript `5.6.3` · Vitest `2.1.9` · Zod `3.25.76`  
> 核心模块：[board-composer.ts](../server/engine/board-composer.ts) · [effect-pipeline.ts](../server/engine/effect-pipeline.ts) · [game-engine.ts](../server/engine/game-engine.ts) · [content-registry.ts](../server/engine/content-registry.ts) · [engine.test.ts](../server/engine/engine.test.ts) · [p0-verify.ts](../scripts/p0-verify.ts)

---

## 1. 核心验证结论

1. **类型检查与单元测试全绿**：
   - `pnpm typecheck`（`tsc --noEmit`）零报错通过。
   - `pnpm test`（`vitest run`）8 项核心单元测试全部通过（含 `star_moon_ring` 16–40 格动态缩放、`twin_star_orbit` 真实多分支岔路、JSON 热注册扩展、结婚礼金/互免过路费/离婚分家/第三方拆散、`mirror_reflect` 反制、立 Flag 翻车检测、密信息隔离与星月低保）。
2. **双模式 15–20 分钟黄金节奏标定完成**：
   - 经校准后的 `standard_15_20m` 预设（`24` 格、`1d8`、`startingCoins=300`、`starCost=190`、`targetStars=3`、`targetNetWorth=1150`、`lapBonus=140`、`maxRounds=12`）在 4 人桌下，**模式 A（摘星竞速）**与 **模式 B（星城大亨）** 均稳定落在 **14.4 ~ 19.5 分钟** 预估游玩区间，且 1–4 号位胜率极其均衡（22%–29%）。
3. **纯数据驱动扩展性实测通过**：
   - 通过 `ContentRegistry.registerItem` / `registerEvent` 运行时注入纯 JSON 道具与事件即可直接进入 `EffectPipeline` 与 `stepTurn` 执行流，无需改动引擎代码。
4. **社交节目效果密集稳定**：
   - 每局平均自然产生约 **2.39–2.63 次婚约**、**1.92–2.24 次离婚分家**、**3.45–4.12 次立 Flag 翻车** 与 **24.87–27.14 条高戏剧度（`dramaScore >= 75`）账本事件**，配合「星月低保」实现 0 人中途出局。

---

## 2. 多套件仿真压测数据（每套件 100 局，共 500 局）

| 验证套件 | 格数 / 骰子 | 平均轮次 | 轮次分布 (`min/P50/P90`) | 提前夺冠率 | 预估桌游时长 (含插嘴缓冲) | 座位胜率分布 (P1..P4) | 均局婚约 / 离婚 / 翻车 / 高戏剧事件 | 耗时 |
|---|---|---|---|---|---|---|---|---|
| **Suite A：模式 A 摘星竞速** | 24 格 · `1d8` | **11.22** | 6 / 12 / 12 | 34% | **14.4 ~ 16.9 分钟** | 29% / 22% / 22% / 27% | 2.39 / 1.92 / 3.45 / 27.14 条 | 1417.1 ms |
| **Suite B：模式 B 星城大亨** | 24 格 · `1d8` | **12.93** | 11 / 13 / 13 | 17% | **16.6 ~ 19.5 分钟** | 28% / 24% / 22% / 26% | 2.63 / 2.24 / 4.12 / 24.87 条 | 1640.0 ms |
| **Suite C1：极速局 (`quick_10m`)** | 16 格 · `2d6` | **7.19** | 3 / 8 / 8 | 65% | **9.2 ~ 10.8 分钟** | 32% / 21% / 19% / 28% | 1.68 / 1.14 / 1.67 / 19.09 条 | 633.0 ms |
| **Suite C2：欢聚局 (`extended_25_30m`)** | 36 格 · `2d6` | **17.15** | 9 / 18 / 18 | 36% | **22.0 ~ 25.9 分钟** | 21% / 32% / 25% / 22% | 2.69 / 2.34 / 3.74 / 36.74 条 | 2880.1 ms |
| **Suite C3：双子星轨岔路图** | 24 格 · `1d8` | **8.55** | 3 / 9 / 12 | 96% | **11.0 ~ 12.9 分钟** | 43% / 24% / 17% / 16% | 1.37 / 0.97 / 2.27 / 19.64 条 | 871.3 ms |

> *注：预估桌游时长按每轮 `25s (人类行动) + 3 × 14s (AI 合并思考+走格动画) = 67s`，并叠加 `15%–35%` 人类主动打字/阅读吐槽缓冲计算。*

---

## 3. P1 开发注意事项（Handoff Notes）

1. **双子星轨近道平衡提示**：`twin_star_orbit` 因存在 `start -> fate_center` 与 `junction_east -> shop_b` 两条近道，走最短路径时提前夺冠率高达 96%、先手胜率偏高（43%）；P1/P2 开局调音台在用户选择双子星轨时，建议默认把 `starCost` 略微上调（如 `+30`）或把 `targetStars` 设为 `4`，即可拉平先手优势并回到 15–20 分钟区间。
2. **桌边异步浮现交互接入**：`RulesetConfig.pauseOnHumanChat` 已默认为 `false`，P1 搭建 Fastify + WebSocket 房间与 React 前端时，人类随时在聊天框发话后棋盘继续流畅走格，服务端 `InterjectionDirector` 异步推回被点名 AI 的冒泡气泡即可。
3. **角色人设与模型池复用**：P1 可直接从 `../civ trpg/souluna-civ/server/agents/providers.ts` 迁移多 Provider 连接池，并加载 `../../识月球角色档案/文明跑团/*.txt` 中的伴侣性格设定作为《星月转盘》的初始桌游人设卡。
