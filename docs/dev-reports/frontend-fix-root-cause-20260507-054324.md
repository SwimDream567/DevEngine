# 前端开发报告 - 2026-05-07

## 完成的任务
1. **修复 Agent 穿模问题 -- 基于 castShape 的"先检测后移动"碰撞策略**
   - 修改文件：
     - `D:\code\DevEngine\web\src\scene\physics.ts` -- 新增 `castShape` 方法
     - `D:\code\DevEngine\web\src\scene\OfficeScene.ts` -- 重写 `moveWithPhysics` 函数
     - `D:\code\DevEngine\web\src\scene\behavior.ts` -- 新增 `stuckTimer` 字段
   - 实现内容：
     - 在 `physics.ts` 的 `PhysicsWorld` 类中新增 `castShape(key, dirX, dirZ, maxDist)` 方法，调用 Rapier 的 `World.castShape` API 做形状扫掠检测
     - `castShape` 使用 Agent 自身的胶囊体形状（从 `collider.shape` 获取），排除自身碰撞体，返回 TOI 距离和碰撞法线
     - 重写 `moveWithPhysics` 为"先检测后移动"策略：先 castShape 检测前方是否有障碍，无碰撞则全速移动；有碰撞则移动到碰撞点然后沿法线切线方向滑动；滑动方向也再做一次 castShape
     - 滑动方向选择：碰撞法线的两个切线方向中，选择与原始移动方向点积更大的那个
     - 导出了 `CAPSULE_RADIUS` 和 `AGENT_RADIUS` 常量
   - 验证方式：阅读 moveWithPhysics 代码确认每次移动前都有 castShape 检测，不会穿模

2. **修复 Agent 原地转圈 -- 旋转基于目标方向而非实际位移**
   - 修改文件：`D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：
     - 新增 `rotateTowards(pet, targetX, targetZ, dt)` 辅助函数
     - 旋转目标基于当前路径点坐标（`pt.x, pt.z`），而非位移方向 `mdx, mdz`
     - 使用 angular lerp（`Math.atan2(Math.sin(diff), Math.cos(diff))`）平滑过渡，速度约 6 rad/s
     - 所有 5 个行走状态（exiting, walking, walking_home, entering, walking_to_meeting）均已替换
   - 验证方式：grep 确认旧的 `Math.atan2(mdx, mdz)` 位移旋转代码已全部移除

3. **增大路径点到达距离**
   - 修改文件：`D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：
     - exiting: 0.15 -> 0.35
     - walking: 0.15 -> 0.35
     - walking_home: 0.2 -> 0.35
     - entering: 0.15 -> 0.35
     - walking_to_meeting: 0.15 -> 0.35
     - 统一为 0.35m，大于 CAPSULE_RADIUS(0.12m)，确保 Agent 不需要贴到路径点才能触发到达
   - 验证方式：grep `advancePath` 确认所有到达距离均为 0.35

4. **改进重寻路策略 -- 固定 2.5s 重寻路改为卡住检测**
   - 修改文件：
     - `D:\code\DevEngine\web\src\scene\OfficeScene.ts` -- 新增 `checkStuck` 辅助函数
     - `D:\code\DevEngine\web\src\scene\behavior.ts` -- 新增 `stuckTimer` 字段
   - 实现内容：
     - 移除所有行走状态中的固定 `repathTimer` 定时器逻辑
     - 新增 `checkStuck(key, behavior, oldX, oldZ, newX, newZ, dt)` 函数
     - 当位移 < 0.01m 时累加 `stuckTimer`，超过 1.5s 触发重寻路
     - 位移正常时重置 `stuckTimer` 为 0
     - 所有 5 个行走状态均已应用
   - 验证方式：grep 确认 `repathTimer` 不再出现在 OfficeScene.ts 中

5. **行为类型更新**
   - 修改文件：`D:\code\DevEngine\web\src\scene\behavior.ts`
   - 实现内容：
     - AgentBehavior 接口新增 `stuckTimer?: number` 可选字段
     - 移除了 `slideAxis` 字段的使用（保留字段定义以兼容旧数据）
   - 验证方式：TypeScript 编译无新增错误

## 遇到的问题
- Rapier 0.12 的 `World.castShape` API 签名需要仔细对照 TypeScript 类型定义。参数顺序为 `(shapePos, shapeRot, shapeVel, shape, maxToi, stopAtPenetration, filterFlags?, filterGroups?, filterExcludeCollider?, filterExcludeRigidBody?, filterPredicate?)`，排除自身碰撞体需要传入 `entry.collider` 而非 handle。
- `Collider.shape` 返回的 `Shape` 对象可以直接传给 `castShape`，无需手动创建新 shape。
- `ShapeColliderTOI.normal1` 是 cast shape 本身的局部空间法线。因为 Agent 胶囊体没有旋转，所以局部空间等于世界空间。
- vue-tsc 报告 1 个已有的类型错误（`App.vue` 中的 `_paused` 属性），与本次修改无关。vite build 成功。

## 待验证
1. 在浏览器中观察 Agent 行走时是否还会穿模（进入墙壁/桌子内部）
2. 观察 Agent 在障碍物附近是否会原地转圈（旋转抖动）
3. 观察 Agent 在被卡住时是否能在 ~1.5 秒后自动重新寻路
4. 观察 Agent 到达路径点是否顺畅（不再在路径点附近反复徘徊）
5. 多个 Agent 同时行走时，agent-agent 分离后是否会抖动（这需要运行时观察）
