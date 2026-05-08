# 前端开发报告 - 2026-05-07

## 完成的任务
1. **修复 Agent 走不出工位的问题**
   - 修改文件：`web/src/scene/OfficeScene.ts`
   - 实现内容：
     - **exiting 状态**（从工位走出来）：移除 `moveWithPhysics` 碰撞检测调用，改为直接按方向移动。Agent 在工位上被桌子、椅子、隔板等碰撞体包围，`resolveCollision` 的 `escapeCollision` 无法在 0.08-0.30 步长内找到逃逸方向，导致 Agent 困在原地。exiting 的目标就是到达 EXIT_POINTS（碰撞体外），因此不需要碰撞检测。
     - **entering 状态**（从外部走回工位）：同样移除 `moveWithPhysics`，改为直接移动。entering 的目标 homePos 在碰撞体内，Agent 需要穿过碰撞体才能到达座位，碰撞检测反而会阻止进入。
     - **保留** `walking`、`walking_home`、`walking_to_meeting` 三个开放区域行走状态的正常碰撞检测。
   - 验证方式：
     - `npx vite build` 构建成功
     - Grep 验证 `moveWithPhysics` 仅在 `walking`（第877行）、`walking_home`（第919行）、`walking_to_meeting`（第1007行）三个状态中调用
     - `exiting` 和 `entering` 使用 `pet.position.x += (dx/dist) * step` 直接移动

## 问题根因分析

Agent 在工位上的行为流程：`sitting -> stand_up -> exiting -> walking`

工位布局密集，每个工位有桌子（2个矩形碰撞体）、椅子（圆形碰撞体）、隔板（多个矩形碰撞体）。Agent 站起来后位于碰撞体中心区域，`escapeCollision` 尝试 8 个方向、步长从 0.08 递增到 0.30，都无法逃出碰撞体范围。

**解决思路**：exiting 是"从碰撞体内走到碰撞体外"的特殊阶段，目标 EXIT_POINTS 本身就在碰撞体外。因此 exiting 阶段不需要碰撞检测。同理 entering 是"从碰撞体外走回碰撞体内"，也不需要碰撞检测。

## 碰撞检测策略（修改后）

| 状态 | 碰撞检测 | 原因 |
|------|----------|------|
| idle_sitting | 无 | 坐在工位上，不需要移动 |
| stand_up | 无 | 原地站起来 |
| **exiting** | **无** | 从碰撞体内逃出，碰撞检测反而阻止逃出 |
| **walking** | **有** | 在开放区域行走，需要避开障碍物 |
| idle_standing | 无 | 原地站立 |
| **walking_home** | **有** | 在开放区域走向工位 EXIT_POINT |
| **entering** | **无** | 从碰撞体外进入工位，需要穿过碰撞体 |
| pull_chair | 无 | 原位操作 |
| sit_down | 无 | 原地坐下 |
| working | 无 | 坐在工位上 |
| **walking_to_meeting** | **有** | 在开放区域走向会议室 |
| meeting_sitting | 无 | 坐在会议室 |

## 待验证
- 在浏览器中观察 Agent 是否能顺利从工位走出来（sitting -> stand_up -> exiting -> walking）
- 观察 Agent 是否能顺利走回工位（walking_home -> entering -> pull_chair -> sit_down）
- 观察多个 Agent 同时活动时是否出现穿模现象（exiting/entering 阶段无碰撞检测）
