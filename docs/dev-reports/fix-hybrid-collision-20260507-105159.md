# 前端开发报告 - 2026-05-07

## 完成的任务
1. **拆分碰撞体和寻路网格数据源**
   - 修改文件：
     - `D:\code\DevEngine\web\src\scene\obstacles.ts`
     - `D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：
     - `buildObstacles()` 返回详细碰撞体（每个工位 2 个圆 + 中心隔板矩形），用于 `resolveCollision` 和 Rapier 物理引擎
     - `buildNavObstacles()` 返回大矩形（整个集群覆盖），用于 A* 寻路网格
     - 导出 `OBSTACLES`（详细碰撞体，37 个障碍物）和 `NAV_OBSTACLES`（大矩形，13 个障碍物）
     - `OfficeScene` 中 `buildNavGrid(NAV_OBSTACLES)` 使用寻路障碍物，`physicsWorld.createObstacleColliders(OBSTACLES)` 和 `resolveCollision` 使用详细碰撞体
   - 验证方式：
     - `vite build` 编译成功
     - `NAV_OBSTACLES` 只在 `buildNavGrid` 调用处使用（grep 确认 3 处引用）
     - `OBSTACLES` 在 `physicsWorld.createObstacleColliders`、`resolveCollision`、`getObstacleColliders`、`isColliding` 默认参数中使用

2. **增强碰撞逃逸机制**
   - 修改文件：`D:\code\DevEngine\web\src\scene\obstacles.ts`
   - 实现内容：
     - `escapeCollision` 从 8 方向增强到 16 方向（22.5 度增量），最大步长从 0.30 增加到 0.60
     - 新增 `escapeMultiBody` 函数：当 Agent 被 2+ 碰撞体同时夹住时，计算所有碰撞法线的加权平均方向并推出
     - `resolveCollision` 末尾增加后置检查：如果最终位置仍在碰撞中，依次尝试 multi-body 逃逸 -> 16 方向逃逸 -> 返回原位置
   - 验证方式：详细碰撞体间隙约 0.44m（planner_desk 到 center_partition），小于 Agent 直径 0.50m，walking Agent 无法通过此间隙。但 A* 寻路用大矩形保证 Agent 不会被引导到间隙中。escapeMultiBody 作为安全网处理意外卡入的情况。

3. **修复 NavGrid Z 坐标偏移 bug**
   - 发现原代码 `CCZ=-2.03` 是带 Z 偏移的值，但又做了 `CCZ + Z`（Z=-2），导致大矩形 Z 中心为 -4.03（正确值应为 -2.03）
   - 在 `buildNavObstacles` 中修正：CCZ=-2.03 直接赋值，不再加 Z 偏移
   - 修正后大矩形 Z 范围 = [-3.36, -0.70]，精确覆盖详细碰撞体范围

## 数据验证

### 详细碰撞体（右集群）
| 碰撞体 | X | Z(偏移后) | 半径 |
|--------|------|----------|------|
| planner_desk | 1.03 | -1.04 | 0.34 |
| planner_arm | 0.58 | -1.04 | 0.34 |
| scaffold_desk | 1.03 | -3.02 | 0.34 |
| scaffold_arm | 0.58 | -3.02 | 0.34 |
| frontend_desk | 3.02 | -1.03 | 0.34 |
| frontend_arm | 3.47 | -1.03 | 0.34 |
| backend_desk | 3.03 | -3.02 | 0.34 |
| backend_arm | 3.47 | -3.02 | 0.34 |
| center_partition | 2.03 | -2.03 | hw=0.22, hd=0.80 |

### 关键间隙宽度（未膨胀 / 膨胀后）
- planner_arm 到 scaffold_arm（垂直）: 1.30m / 0.80m -- 足够
- planner_desk 到 center_partition（水平）: 0.44m / 不够 Agent 通过 -- A* 不让 Agent 走这条路
- 两集群之间（planner_arm 到 reviewer_arm）: ~0.02m -- exiting 跳过碰撞所以不受影响

### 寻路大矩形
- 右集群: center=(2.02, -2.03), hw=1.79, hd=1.33
- 左集群: center=(-2.02, -2.03), hw=1.79, hd=1.33

## 遇到的问题
1. 原代码 CCZ 偏移 bug：CCZ=-2.03 是带偏移的值但又加了 Z=-2，导致 NavGrid 覆盖范围偏下。在 buildNavObstacles 中修正。

## 待验证
1. 在浏览器中运行场景，观察 Agent 行为：
   - working Agent 坐在工位不动（详细碰撞体不影响 sitting 状态）
   - Agent 从工位出来（exiting）能顺利走到 EXIT_POINTS（跳过碰撞检测）
   - Agent 在开放区域行走（walking）不穿过桌子（碰撞检测阻挡 + A* 绕行）
   - Agent 走回工位（entering）能顺利走到 homePos（跳过碰撞检测）
   - Agent 在桌子附近行走时不被卡住（escapeMultiBody + 16 方向逃逸）
2. 检查 A* 寻路路径是否绕过集群区域（NavGrid 用大矩形）
3. 检查碰撞推出不会把 Agent 推进桌子内部（Phase C 的 obstacle 验证 + escapeMultiBody）
