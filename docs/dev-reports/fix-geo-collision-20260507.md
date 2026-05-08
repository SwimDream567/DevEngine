# 前端开发报告 - 2026-05-07

## 完成的任务
1. **彻底重写碰撞检测：放弃 Rapier castShape，改用简单几何碰撞**
   - 修改文件：
     - `web/src/scene/obstacles.ts` — 新增 `resolveCollision()` 函数
     - `web/src/scene/OfficeScene.ts` — 重写 `moveWithPhysics` 闭包，移除 Rapier 运行时依赖
   - 实现内容：
     - 在 `obstacles.ts` 中新增 `resolveCollision(x, z, targetX, targetZ, agentRadius, excludeOwner?)` 函数
     - 算法：将目标位置与所有障碍物（圆形用距离检查，矩形用膨胀 AABB 检查）做碰撞检测，碰撞时沿最短穿透轴推出，迭代 3 次处理多重碰撞
     - 天然处理初始重叠（Agent 站起来时与椅子碰撞体重叠），无需穿透逃逸机制
     - `moveWithPhysics` 从 80+ 行 castShape + 滑动逻辑简化为 6 行：计算目标位置 -> 调用 resolveCollision -> 返回修正位置
     - 移除 `physicsWorld.step()` 调用（不再需要每帧步进物理世界）
     - 移除 `physicsWorld.setAgentPosition()` 调用（碰撞检测不再依赖 Rapier 刚体位置）
     - 保留 `physicsWorld.init()` / `registerAgent()` / `dispose()` 用于未来可能的物理扩展
     - 保留 Agent-Agent 分离逻辑（距离 < 0.65 时推开）不变
     - 保留 `rotateTowards`（基于目标方向的 lerp 旋转）不变
     - 保留 A* 寻路集成不变
   - 验证方式：
     - `vite build` 编译成功，无类型错误
     - Grep 确认 `castShape` 仅在注释中出现，不再有运行时调用
     - Grep 确认 `resolveCollision` 在 `moveWithPhysics` 中正确调用
     - Grep 确认 `rotateTowards` 在所有 5 个行走状态中保留不变
     - Grep 确认 `physicsWorld.step()` 和 `physicsWorld.setAgentPosition()` 不再被调用

## 遇到的问题
无。方案设计清晰，`obstacles.ts` 中已有 `moveWithAvoidance` 函数作为参考，`resolveCollision` 本质上是其简化版本（不需要滑动方向计算，只需推出处理）。

## 技术决策说明
- **为什么不用 `excludeOwner` 参数**：`moveWithPhysics` 的简化版暂不传入 `excludeOwner`。Agent 站起来时虽然与椅子重叠，但 `resolveCollision` 的推出逻辑会自动将 Agent 推到椅子外面——这正是我们想要的行为。如果后续发现 Agent 被自己的椅子卡住（推出方向不对），可以轻松加上 `excludeOwner` 参数跳过自己的椅子。
- **为什么保留 Rapier init**：不破坏性地移除物理引擎。`physics.ts` 文件保留，`physicsWorld.init()` 和 `registerAgent()` 调用保留（加了 `physicsEnabled` 守卫），但不参与碰撞检测逻辑。
- **AGENT_COLLISION_RADIUS = 0.25**：与 `pathfinding.ts` 中的 `AGENT_RADIUS` 一致，确保 A* 网格膨胀和碰撞检测膨胀一致。

## 待验证
- [ ] 浏览器中运行，观察 Agent 站起后能否正常走动（不被椅子卡住）
- [ ] 观察多 Agent 同时行走时碰撞分离是否正常
- [ ] 观察会议流程（4 个 Agent 走到会议角）是否正常
- [ ] 如 Agent 被自己椅子推出方向不佳，考虑在 `moveWithPhysics` 中传入 `excludeOwner` 参数
