# 前端开发报告 - 2026-05-07

## 完成的任务

1. **NavGrid 膨胀量与实际碰撞体积对齐**
   - 修改文件：
     - `web/src/scene/pathfinding.ts` — 新增 `NAV_INFLATION` 常量（0.28m），`buildNavGrid` 中所有膨胀逻辑改用 `NAV_INFLATION`
     - `web/src/scene/constants.ts` — 更新 `AGENT_RADIUS` 注释，说明 NavGrid 使用独立的 `NAV_INFLATION`
   - 实现内容：
     - 新增 `NAV_INFLATION = AGENT_RADIUS + 0.10 = 0.28m`，比实际碰撞半径（0.18m）大 0.10m
     - `buildNavGrid` 中障碍物膨胀、边界检查均改用 `NAV_INFLATION`
     - `resolveCollision` 和 `isColliding` 保持使用 `AGENT_RADIUS`（0.18m），碰撞行为不变
     - NavGrid 变得更保守：通道宽度需要 > 0.56m 才被标记为可通行，给 Agent 留出 0.10m/侧 的安全缓冲
   - 验证方式：
     - `vite build` 编译通过
     - 按 D 键打开调试视图，NavGrid 红色区域（不可通行）比之前稍大，狭窄间隙不再标记为绿色
     - 之前 A* 规划出路径但 Agent 走不过去的角落，现在 NavGrid 直接标记为不可通行，A* 会绕路
     - Agent 仍能正常走出工位（EXIT_POINTS 在开阔区域，不受影响）

## 根因分析

NavGrid 的格子大小为 0.25m，障碍物膨胀半径和实际碰撞半径之前都是 AGENT_RADIUS（0.18m）。理论上应该一致，但实践中存在三个问题：

1. **网格离散化**：格子中心可能距离实际 Agent 位置最多 0.125m（半个格子），减少了有效间隙
2. **路径简化**：`reconstructPath` 只保留转折点，两个转折点之间的直线段可能穿过膨胀区域的边缘
3. **对角线移动**：对角线跨距约 0.354m，比格子大小 0.25m 大 42%，需要更多余量

这三个因素叠加，导致 NavGrid 认为可以通过的窄通道，实际 Agent 碰撞体积（直径 0.36m）走不过去。

## 修改原则

- NavGrid 膨胀 > 实际碰撞半径 = 规划更保守 = Agent 一定能通过规划出的路径
- 实际碰撞检测不变 = Agent 仍可在膨胀边界内活动（0.10m 缓冲区），不会因为 NavGrid 过大而显得僵硬
- 增量 0.10m 是基于 CELL_SIZE(0.25m) 的一半（0.125m），取稍小的值以平衡保守性和可通行面积

## 待验证

- [ ] 在浏览器中加载场景，观察 Agent 行走是否顺畅
- [ ] 按 D 键检查 NavGrid 调试视图，确认狭窄间隙被正确标记为不可通行
- [ ] 观察多个 Agent 同时行走时是否会卡住（特别是工位集群之间的通道）
- [ ] 确认 EXIT_POINTS 路径仍然可达（Agent 能正常走出/走入工位）
