# 开发计划 - 主动避让系统

## 需求概述

DevEngine 的 3D 办公室场景中 7 个 Agent 在行走时频繁卡住。当前碰撞系统是"被动"的（先移动，碰到再推出），导致反复碰撞-推出循环。用户要求从"主动避让"入手解决，不再继续优化碰撞推出方向。

## 项目现状

- 技术栈：Three.js (前端) + TypeScript，纯前端项目，无后端 API 依赖
- 已有碰撞系统：四阶段 resolveCollision (Phase 0: 对冲检测 + Phase A: sweep 二分搜索 + Phase B: 墙壁滑动 + Phase C: Agent-Agent 推开)
- 已有寻路系统：A* 算法 + NavGrid，8 方向移动，octile distance 启发式
- 已有避让机制：checkHeadOnConflict（对冲时横向偏移）、avoidAgents（距离过近时对称推开）
- 已有恢复机制：checkStuck（1.5s 位移低于阈值触发重寻路）、repathOrFallback（连续 3 次重寻路失败后放弃目标）
- 已知 Bug（已在之前的诊断报告中记录，部分已修复）：
  - exiting/entering 模式无碰撞检测导致 Agent 穿过其他 Agent
  - nearestWalkable 搜索半径过小导致 findPath 失败
  - 边界 clamp 与 NavGrid 不匹配
  - 会议角障碍物过密

## 卡住场景完整清单

### 场景 1：Agent vs Agent 面对面卡住（对冲卡死）

**现象**：两个 Agent 沿相反方向行走，在窄通道中相遇，互相推来推去，位移反复跳变。

**根因分析**：
1. `checkHeadOnConflict` 虽然检测到对冲并添加横向偏移，但偏移方向取决于 `myKey < other.key` 的字典序比较。当两个 Agent 的路径恰好在同一轴线上时，偏移后的方向仍然可能导致碰撞。
2. `avoidAgents` 在 Phase C 中被调用，对两个 Agent 对称推开各 50% 重叠量。下一帧两个 Agent 又沿各自方向前进，再次碰撞，再次推开 —— 形成高频振荡。
3. 推开方向可能指向墙壁或障碍物，此时 `isColliding` 检查阻止推开，Agent 完全无法避让。

**严重度**：高（最频繁发生的卡住场景）

### 场景 2：Agent vs Agent + 障碍物三角卡住

**现象**：两个 Agent 在障碍物旁边相遇，一个 Agent 被推到墙角，另一个 Agent 被推回来，双方都无法移动。

**根因分析**：
1. Agent A 被推开到障碍物表面附近，`sweepMove` 检测到碰撞后截断移动。
2. `slideAlongWall` 尝试沿墙壁滑动，但滑动方向被 Agent B 阻挡。
3. `avoidAgents` 尝试将 Agent A 推离 Agent B，但推离方向指向障碍物内部（`isColliding` 返回 true），推力被拒绝。
4. 形成三角锁定：墙壁 - Agent A - Agent B。

**严重度**：高

### 场景 3：Agent 碰到障碍物角落卡住

**现象**：Agent 沿障碍物边缘移动时，在转角处卡住，原地踏步。

**根因分析**：
1. Agent 沿障碍物表面滑动（`slideAlongWall`），到达角落时 X 轴和 Z 轴方向的滑动都失败。
2. 路径的下一个 waypoint 在障碍物另一侧，A* 路径在转角处的简化路径可能穿过障碍物膨胀边缘。
3. `checkStuck` 检测到卡住但 `repathOrFallback` 重寻路到同一目标，路径仍然经过同一转角。

**严重度**：中

### 场景 4：路径规划穿过不可通行区域

**现象**：Agent 的 A* 路径经过实际不可通行的区域（如障碍物膨胀边界附近），导致 Agent 无法跟随路径。

**根因分析**：
1. NavGrid 的 CELL_SIZE=0.25m，离散化精度有限。路径简化（`reconstructPath` 保留拐点）后的直线段可能穿越 NavGrid 上标记为 walkable 但实际被碰撞体阻挡的区域。
2. NavGrid 不考虑动态障碍物（其他 Agent），路径可能穿过其他 Agent 当前占据的位置。

**严重度**：中

### 场景 5：多 Agent 拥堵在狭窄区域

**现象**：3+ 个 Agent 在会议角或走廊等狭窄区域相遇，互相推挤导致大面积拥堵。

**根因分析**：
1. `avoidAgents` 只考虑两两关系，缺乏全局协调。A 推离 B 的方向可能推向 C。
2. 所有 Agent 都不减速，全速冲入拥堵区域后再尝试推出。
3. 路径规划不考虑其他 Agent 的位置，多个 Agent 被分配到相近的目标点。

**严重度**：中

## 方案对比

### 方案 A：Social Force Model（社会力模型）

**核心思想**：每个 Agent 受到来自其他 Agent 和障碍物的"排斥力"，距离越近力越大。Agent 的实际速度 = 期望速度 + 排斥力偏移。

**优点**：
- 实现相对简单，只需在每个 Agent 上叠加力向量
- 效果自然流畅（行人群仿真领域经典算法）
- 容易调参（排斥力强度、衰减距离）

**缺点**：
- 力模型可能导致振荡（两个 Agent 的排斥力反复推来推去）
- 没有保证不碰撞的数学证明（可能仍有穿透）
- 需要仔细调参避免"力场"过强导致 Agent 被弹飞

**预估改动量**：中等。需要在 `obstacles.ts` 中新增社会力计算函数，在 `OfficeScene.ts` 的移动逻辑中集成。

### 方案 B：预测式避让 + 优先级让路（推荐）

**核心思想**：
1. 移动前预测下一步是否会造成碰撞（lookahead）
2. 如果预测到碰撞，根据优先级决定谁让路、往哪让
3. 接近其他 Agent 时减速，而不是全速撞上去
4. 寻路时把附近 Agent 作为临时障碍物绕开

**优点**：
- "主动"而非"被动"——在碰撞发生前就避让
- 优先级机制彻底解决对冲振荡（一方停/让，另一方通过）
- 速度调节让行为看起来更自然（像真人走路）
- 改动量可控，逐步叠加每个策略

**缺点**：
- 需要额外的预测计算（每帧对每个 Agent 做前瞻）
- 优先级设计需要考虑公平性（不能总让同一个 Agent 让路）

**预估改动量**：中等偏小。主要修改 `obstacles.ts` 和 `OfficeScene.ts` 的移动逻辑。

### 方案 C：RVO/ORCA（最优互惠速度障碍）

**核心思想**：计算每个 Agent 的"速度障碍"（当前速度下会导致碰撞的区域），然后选择该区域外的最优速度。ORCA 保证多个 Agent 在数学上不会碰撞。

**优点**：
- 有严格的数学证明保证无碰撞
- 处理多 Agent 场景非常优雅
- 速度快（线性时间复杂度）

**缺点**：
- 实现复杂度较高（需要实现线性规划求解）
- 需要速度空间而非位置空间的设计，与现有代码架构差异大
- 可能过度工程化（场景只有 7 个 Agent）

**预估改动量**：大。需要重构移动系统。

### 方案选择：方案 B（预测式避让 + 优先级让路）

理由：
1. 改动量最小，可以逐步叠加，每步都能看到效果
2. 优先级让路彻底解决对冲振荡（这是最频繁的卡住场景）
3. 不需要引入新依赖或重构架构
4. 保留现有的碰撞检测作为安全网

## 推荐方案详细设计

### 核心策略 1：移动前预测碰撞（Lookahead Collision Check）

在 `moveWithPhysics` 中，先用当前速度方向做一次前瞻检测（lookahead），如果下一帧会碰到其他 Agent，提前调整方向。

```
当前流程：计算目标位置 -> resolveCollision -> 被推出 -> 下一帧重复
新流程：计算目标位置 -> 前瞻检测 -> 调整方向/减速 -> resolveCollision -> 平滑到达
```

实现要点：
- lookahead 距离 = 当前速度方向 * (AGENT_RADIUS * 4)，约 0.72m
- 在移动方向上做射线检测（复用现有的 sweepMove 逻辑），检测是否会碰到其他 Agent
- 如果会碰到，根据策略 2（优先级）决定减速或偏转

### 核心策略 2：优先级让路（Priority Yield）

当两个 Agent 可能碰撞时，优先级低的 Agent 主动让路（减速或偏转），优先级高的 Agent 正常通过。

优先级规则（确定性，避免振荡）：
- **静态优先级**：基于 Agent 的 key 字典序（与现有 `checkHeadOnConflict` 一致）
- **动态调整**：连续让路 3 次后提升优先级，避免同一个 Agent 总是让路
- **上下文感知**：正在 `walking_home` 或 `walking_to_meeting` 的 Agent 优先级高于 `walking`（有明确目的地的优先）
- **状态感知**：`idle_standing` 的 Agent 优先级最低（站着不动的应该让路）

### 核心策略 3：接近减速（Speed Damping）

当 Agent 接近其他 Agent 或障碍物时，逐步降低移动速度，而不是全速冲入。

实现要点：
- 检测范围内（1.5m）有其他 Agent 时，根据距离衰减速度
- 衰减公式：`actualSpeed = baseSpeed * max(0.2, min(1.0, (dist - AGENT_RADIUS * 2) / DAMPING_RANGE))`
- 当距离 < AGENT_RADIUS * 2 + 0.15 时（即将碰撞），速度降到 20%
- 减速给优先级让路策略留出反应时间

### 核心策略 4：路径感知避让（Dynamic Obstacle in Pathfinding）

在 A* 寻路时，将附近 Agent 的当前位置作为临时障碍物加入 NavGrid。

实现要点：
- 不是每帧重建整个 NavGrid（太慢），而是只在 `requestPath` 调用时临时标记
- 将其他 Agent 当前位置周围的 1-2 个格子标记为 blocked
- 这样规划出的路径自然绕开其他 Agent
- 时效性：repath 周期内有效（当前 repathTimer 每隔几秒触发一次）

### 核心策略 5：可靠卡住恢复（Robust Stuck Recovery）

改进现有的 `checkStuck` / `repathOrFallback` 机制。

改进点：
- 卡住检测阈值从位移 < 0.01 降低到考虑"有效位移"（沿目标方向的位移，而非总位移）
- 连续卡住 2 次后不再重寻路到同一目标，而是主动选择一个远离当前位置的新目标
- 卡住 5 秒以上时，启动紧急恢复：向远离所有障碍物和 Agent 的方向移动一步

## 任务清单

### Phase 0：准备工作

1. **添加避让常量配置** `[id: be-0]`
   - 文件：`web/src/scene/constants.ts`
   - 内容：新增主动避让相关常量：
     - `AVOIDANCE_LOOKAHEAD_DIST = 0.72`（前瞻检测距离，AGENT_RADIUS * 4）
     - `AVOIDANCE_DETECT_RANGE = 1.5`（检测范围内其他 Agent 的距离）
     - `AVOIDANCE_SLOW_RANGE = 1.0`（开始减速的距离）
     - `AVOIDANCE_MIN_SPEED_RATIO = 0.2`（最低速度比例）
     - `AVOIDANCE_YIELD_OFFSET = 0.4`（让路时的横向偏移量）
   - 验证：常量值在 constants.ts 中存在，TypeScript 编译通过
   - parallel: true
   - depends_on: []

### Phase 1：核心避让逻辑（obstacles.ts）

2. **实现前瞻碰撞预测函数** `[id: be-1]`
   - 文件：`web/src/scene/obstacles.ts`
   - 内容：新增 `predictCollision` 函数：
     - 输入：当前 Agent 位置、移动方向、移动速度、其他 Agent 位置列表
     - 逻辑：在移动方向上做射线检测，检查是否会碰到其他 Agent
     - 返回：`{ willCollide: boolean, threatAgent?: { x, z, key, dist } }`
     - 不检测静态障碍物（那些由 sweepMove 处理），只检测动态的 Agent
   - 验证：函数能正确检测到前方 0.72m 内的其他 Agent
   - parallel: true
   - depends_on: [be-0]

3. **实现优先级计算函数** `[id: be-2]`
   - 文件：`web/src/scene/obstacles.ts`
   - 内容：新增 `computePriority` 函数：
     - 输入：Agent key、当前 mode、连续让路计数
     - 优先级规则：
       - `walking_home` / `walking_to_meeting`：+2（有明确目的地）
       - `walking`：+1
       - `idle_standing`：0
       - key 字典序较小的：+0.5（打破平局的确定性规则）
       - 连续让路 >= 3 次后：+3（避免总是同一个人让路）
     - 返回：数值优先级（越高越优先通过）
   - 验证：函数返回合理的优先级数值
   - parallel: true
   - depends_on: []

4. **实现让路方向计算函数** `[id: be-3]`
   - 文件：`web/src/scene/obstacles.ts`
   - 内容：新增 `computeYieldDirection` 函数：
     - 输入：当前移动方向、威胁 Agent 位置、当前 Agent 位置、Agent key
     - 逻辑：
       - 计算从威胁 Agent 到自身的方向向量
       - 取该向量的垂直分量作为让路方向
       - 方向确定性：key 字典序决定左偏还是右偏（与 checkHeadOnConflict 一致）
       - 让路偏移量 = `AVOIDANCE_YIELD_OFFSET`
     - 返回：`{ offsetX, offsetZ }` 或 `null`（无需让路时）
   - 验证：两个对冲 Agent 的让路方向相反，不会同向偏移
   - parallel: false
   - depends_on: [be-2]

5. **重构 resolveCollision 集成主动避让** `[id: be-4]`
   - 文件：`web/src/scene/obstacles.ts`
   - 内容：修改 `resolveCollision` 函数：
     - 新增参数：`myMode?: string`, `yieldCount?: number`
     - 在 Phase 0（现有 checkHeadOnConflict）之前，新增主动避让阶段：
       1. 调用 `predictCollision` 检测前方是否有 Agent
       2. 如果有，调用 `computePriority` 比较自己和威胁 Agent 的优先级
       3. 如果自己优先级更低，调用 `computeYieldDirection` 计算让路方向
       4. 将让路偏移叠加到移动方向上（替代或补充现有 checkHeadOnConflict）
     - 保留现有 Phase A/B/C 作为安全网
     - `checkHeadOnConflict` 在主动避让生效后可以简化为兜底逻辑
   - 验证：对冲场景下一个 Agent 明确让路，不再出现对称推出振荡
   - parallel: false
   - depends_on: [be-1, be-3]

### Phase 2：速度控制（OfficeScene.ts）

6. **实现接近减速逻辑** `[id: be-5]`
   - 文件：`web/src/scene/OfficeScene.ts`
   - 内容：在 `moveWithPhysics` 中添加速度调节：
     - 计算当前 Agent 到所有其他 Agent 的最小距离
     - 如果距离 < `AVOIDANCE_SLOW_RANGE`，衰减步长（step）：
       ```
       dampRatio = max(0.2, (minDist - AGENT_RADIUS * 2) / AVOIDANCE_SLOW_RANGE)
       step = step * dampRatio
       ```
     - 在所有行走模式（walking、walking_home、walking_to_meeting）中应用
   - 验证：Agent 接近其他 Agent 时移动速度明显减慢
   - parallel: false
   - depends_on: [be-0]

7. **传递 Agent mode 和 yieldCount 到 resolveCollision** `[id: be-6]`
   - 文件：`web/src/scene/OfficeScene.ts`
   - 内容：
     - 修改 `moveWithPhysics` 函数签名，新增 `mode` 和 `yieldCount` 参数
     - 在所有调用 `moveWithPhysics` 的地方（walking、walking_home、walking_to_meeting）传入当前 mode
     - 在 `AgentBehavior` 接口中新增 `yieldCount?: number` 字段
     - 让路后 yieldCount++，成功移动一段距离后 yieldCount 重置
   - 验证：resolveCollision 能获取到调用者的 mode 信息
   - parallel: false
   - depends_on: [be-4]

### Phase 3：路径感知避让（pathfinding.ts）

8. **寻路时临时标记 Agent 位置为障碍物** `[id: be-7]`
   - 文件：`web/src/scene/pathfinding.ts`
   - 内容：
     - 修改 `findPath` 函数，新增可选参数 `dynamicObstacles?: { x: number; z: number }[]`
     - 在 A* 开始前，将 dynamicObstacles 中的位置周围的格子（1 格范围）临时标记为 blocked
     - A* 完成后恢复原始格子状态（不修改原始 NavGrid.cells）
     - 如果没有 dynamicObstacles，行为与现有逻辑完全一致
   - 验证：传入 dynamicObstacles 后路径绕开指定位置
   - parallel: true
   - depends_on: []

9. **在 requestPath 中传入其他 Agent 位置** `[id: be-8]`
   - 文件：`web/src/scene/OfficeScene.ts`
   - 内容：
     - 修改 `requestPath` 方法，收集其他 Agent 当前位置作为 dynamicObstacles
     - 调用 `findPath(navGrid, x, z, tx, tz, dynamicObstacles)` 传入这些位置
     - 只包含距离起点 3m 以内的 Agent（远处的不影响当前路径）
   - 验证：Agent 的寻路路径绕开附近的其他 Agent
   - parallel: false
   - depends_on: [be-7]

### Phase 4：卡住恢复改进

10. **改进 checkStuck 检测和 repathOrFallback 恢复** `[id: be-9]`
    - 文件：`web/src/scene/OfficeScene.ts`
    - 内容：
      - 改进 `checkStuck`：新增"有效位移"计算（沿目标方向的位移分量），比纯距离更准确
      - 改进 `repathOrFallback`：
        - 第 1 次卡住：重寻路（现有逻辑，但带随机 jitter）
        - 第 2 次卡住：选择一个远离当前位置的新休闲目标（而不是重寻路到同一目标）
        - 第 3 次卡住：强制 `idle_standing` 冷却 3 秒后重新选择目标
      - 新增 `repathCount` 到 `AgentBehavior` 接口（注意：现有代码已有此字段）
    - 验证：卡住 5 秒内 Agent 能恢复移动（选择新目标或重新寻路成功）
    - parallel: true
    - depends_on: []

11. **新增紧急恢复机制** `[id: be-10]`
    - 文件：`web/src/scene/obstacles.ts`
    - 内容：在 `escapeCollision` 中增加更激进的逃逸策略：
      - 当普通 16 方向 escape 失败后，尝试向"远离所有障碍物质心"的方向移动
      - 计算所有碰撞障碍物的质心，取反方向
      - 步长从 0.08 增加到 0.3（当前已是 0.6 上限，确认足够）
      - 此为"最后手段"，只在所有其他方法失败后调用
    - 验证：即使 Agent 完全被围住，也能在 3-5 帧内找到出路
    - parallel: true
    - depends_on: []

### Phase 5：调试与验证

12. **为 Debug 视图添加避让状态可视化** `[id: be-11]`
    - 文件：`web/src/scene/OfficeScene.ts`
    - 内容：
      - 在 debug 视图（D 键切换）中新增：
        - Agent 之间的避让力方向线（黄色箭头）
        - 当前速度衰减比例（文本标签）
        - 让路状态指示（正在让路的 Agent 显示不同颜色）
      - 在 `updateDebugVisualization` 中更新这些元素
    - 验证：按 D 键后能看到 Agent 之间的避让力线和速度信息
    - parallel: true
    - depends_on: [be-4, be-5]

## 任务依赖拓扑

```
Phase 0:  be-0 (常量) ──────────────────────────────────────────
              │                                                   │
Phase 1:  be-1 (前瞻预测)     be-2 (优先级)                      │
              │                   │                               │
           be-3 (让路方向) ←──────┘                               │
              │                                                   │
           be-4 (集成 resolveCollision) ←── be-1 + be-3          │
              │                                                   │
Phase 2:  be-5 (减速逻辑) ←── be-0                              │
           be-6 (传参) ←── be-4                                  │
                                                                    │
Phase 3:  be-7 (路径感知) ──┐                                     │
           be-8 (传参) ←────┘                                     │
                                                                    │
Phase 4:  be-9 (改进 checkStuck) ─── 与 Phase 1-2 并行             │
           be-10 (紧急恢复) ─── 与所有并行                         │
                                                                    │
Phase 5:  be-11 (调试可视化) ←── be-4 + be-5
```

**并行分组**：
- **Phase 0 + Phase 1 前半 + Phase 3 + Phase 4**（可并行）：be-0, be-1, be-2, be-7, be-9, be-10
- **Phase 1 后半**（依赖前半）：be-3 (依赖 be-2), be-4 (依赖 be-1 + be-3)
- **Phase 2**（依赖 Phase 1）：be-5 (依赖 be-0), be-6 (依赖 be-4), be-8 (依赖 be-7)
- **Phase 5**（依赖 Phase 1+2）：be-11 (依赖 be-4 + be-5)

## 涉及文件汇总

| 文件 | 改动类型 | 涉及任务 |
|------|----------|----------|
| `web/src/scene/constants.ts` | 新增常量 | be-0 |
| `web/src/scene/obstacles.ts` | 新增函数 + 修改 resolveCollision | be-1, be-2, be-3, be-4, be-10 |
| `web/src/scene/OfficeScene.ts` | 修改 moveWithPhysics + requestPath + checkStuck + 调试可视化 | be-5, be-6, be-8, be-9, be-11 |
| `web/src/scene/pathfinding.ts` | 修改 findPath 签名 | be-7 |
| `web/src/scene/behavior.ts` | AgentBehavior 接口新增字段 | be-6 |

## 验收标准

### 功能验收

1. **对冲不再卡住**：两个 Agent 面对面行走时，其中一个减速并让路，另一个正常通过。连续观察 2 分钟无卡住现象。
2. **角落不再卡住**：Agent 沿墙壁行走经过转角时，能平滑转弯。连续观察 2 分钟无原地踏步。
3. **三角不再卡住**：两个 Agent 在障碍物旁边相遇时，其中一个主动绕开，不形成三方锁定。
4. **拥堵自动疏散**：3+ Agent 在狭窄区域相遇时，逐个通过而非互相推挤。
5. **现有功能不受影响**：会议流程（stand_up -> walking_to_meeting -> meeting_sitting -> meeting_stand_up -> walking_home）、坐站动画、工位进出均正常工作。

### 性能验收

1. **帧率不低于 30fps**：7 个 Agent 同时行走时，帧率不低于当前水平（主动避让计算的增量应 < 0.5ms/帧）。
2. **寻路延迟不增加**：dynamicObstacles 参数不应显著增加 findPath 的耗时（增量 < 1ms）。

### 行为自然度

1. **减速平滑**：Agent 接近其他 Agent 时速度平滑降低，没有突然停顿。
2. **让路方向合理**：让路偏移方向避开障碍物和墙壁，不会让路到碰撞体内部。
3. **无"让路振荡"**：同一个 Agent 不会连续让路超过 3 次（动态优先级提升机制生效）。

## 实施顺序建议

推荐按以下顺序逐步实施，每步完成后都可独立验证效果：

1. **第一步**（解决 80% 的对冲卡住）：be-0 + be-1 + be-2 + be-3 + be-4 + be-5 + be-6
2. **第二步**（解决路径穿过 Agent）：be-7 + be-8
3. **第三步**（增强恢复能力）：be-9 + be-10
4. **第四步**（调试工具）：be-11

## 风险和注意事项

1. **现有代码注释中的行号可能已过时**：诊断报告中引用的行号与当前代码可能不一致（诊断后代码可能已被修改），实施时应以当前代码为准。
2. **exiting/entering 模式**：这两个模式故意禁用了碰撞检测（Agent 需要穿过工位碰撞体）。主动避让的减速逻辑不应影响这两个模式。在 be-5 实现时需要排除这两个模式。
3. **checkHeadOnConflict 已存在**：现有的对冲检测逻辑与新增的 predictCollision 有功能重叠。be-4 中需要决定是替代还是共存。推荐：替代。新的 predictCollision 更通用。
4. **constants.ts 中 AGENT_RADIUS = 0.18**：所有避让距离的计算都基于此值，修改时保持一致。
5. **NavGrid 的 CELL_SIZE = 0.25**：dynamicObstacles 标记格子时，一个 Agent 占 1-2 个格子（半径 0.18m < 0.25m，约 1 格）。
