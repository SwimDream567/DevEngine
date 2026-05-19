# 前端经验沉淀

### 2026-05-07 - 精确碰撞体积重构（去掉集群边界）
- 发现：deskCorner 模型局部空间范围是 x=[0,0.974] z=[-0.974,0]，原点是 L 型的内角点（不是视觉中心）。根据 Three.js 变换顺序 T*R*S*local，rot=0+no mirror 时世界范围是 x=[deskPos.x, deskPos.x+0.974] z=[deskPos.z-0.974, deskPos.z]；rot=PI+mirror 时等效于 rot=0+no mirror（两次翻转抵消）；rot=0+mirror 时 X 翻转；rot=PI+no mirror 时 X 和 Z 都翻转。
- 发现：用精确矩形（0.974x0.974）替代原来的圆形（r=0.34，直径 0.68）后，碰撞面积增大了约一倍。但这更准确反映了实际桌子的占地面积。8 张桌子的矩形 + 4 个隔板矩形（精确尺寸）+ 8 个椅子圆形共同形成了密集的不可通行区域，A* 寻路自然绕行。
- 发现：碰撞和寻路可以共用同一套数据（OBSTACLES），不需要两套。之前 buildNavObstacles() 用大矩形覆盖整个集群是为了避免 A* 穿过集群内部的间隙。精确矩形后，8 张桌子 + 隔板的组合已经足够密集，间隙极小（约 0.03m），远不够 Agent 通过（需要 0.50m），A* 自然无法穿过。
- 发现：paneling 模型尺寸为 0.5m x 0.03m x 0.595m（长x厚x高）。旋转 PI/2 后世界空间变为 0.03m x 0.5m。多个面板拼合时，精确覆盖范围需要根据每个面板的中心位置计算。例如垂直分隔线覆盖 z=[-1.26, 1.22]（hd=1.24），水平分隔线覆盖 x=[0.79, 3.27]（hw=1.24）。
- 发现：椅子圆形碰撞（r=0.18）位于桌子矩形碰撞内部，是冗余的——任何外部 Agent 无法到达椅子位置（必须先穿过桌子碰撞体）。但保留椅子碰撞不会影响性能（isColliding 是 O(n) 简单循环，31 个障碍物可忽略不计），且为将来桌子布局调整留有余地。
- 教训：精确碰撞体积的关键是正确计算模型的世界空间 AABB。不同 rotation + mirror 组合需要逐一推导变换公式，不能凭直觉。用 Python 脚本验证计算结果比在浏览器中调试更高效。

### 2026-05-07 - 拆分碰撞体和寻路网格数据源
- 发现：原来 buildObstacles() 中 CCZ=-2.03 是带 Z 偏移的值（等于 -0.03 + DESK_Z_OFFSET(-2)），但原代码又做了 `CCZ + Z` 导致大矩形 Z 中心变成 -4.03（实际应为 -2.03）。这个 bug 导致 NavGrid 覆盖范围偏下约 2m。
- 发现：碰撞检测和寻路网格可以/应该使用不同的障碍物数据。碰撞用详细碰撞体（桌子/桌臂/隔板各自独立的圆形/矩形），寻路用大矩形（覆盖整个集群）。exiting/entering 跳过碰撞检测所以不受详细碰撞体间隙影响；walking Agent 被 A*（大矩形）引导绕过集群所以不会走进去。
- 发现：多体逃逸机制（escapeMultiBody）可以在 Agent 被多个碰撞体夹住时，计算所有碰撞法线的平均方向推出。配合原有 16 方向递增步长逃逸（escapeCollision），可以处理详细碰撞体的间隙陷阱问题。
- 教训：当数据有两套不同用途（碰撞 vs 寻路），必须明确拆分为独立函数导出，避免混用导致行为矛盾。碰撞体数量从 13 增加到 37，但因为 isColliding 是 O(n) 简单循环，性能影响可忽略。

### 2026-05-07 - 三大 Bug 修复（会议触发/互避/原地踏步）
- 发现：`startMeeting()` 方法定义完整但无调用者——自动触发逻辑不能只靠 WebSocket 或外部 API，必须在 animate 循环中添加倒计时触发。
- 发现：MEETING_CHAIRS 坐标必须手动验证是否在所有膨胀后的碰撞体外。碰撞膨胀 = 原始半径 + AGENT_RADIUS(0.25)，lounge chair r=0.25 膨胀后 r=0.50，coffee table hw/hd=0.45 膨胀后 0.70，left wall 膨胀后右边界 x=-6.45。所有会议椅坐标必须距这些膨胀边界有足够余量（至少 0.15m）。
- 发现：`resolveCollision(from, from, radius, others)` 形式（fromX=toX, fromZ=toZ）只触发 Phase C 的 agent-agent 避让，不执行 Phase A 的静态碰撞扫描。这非常适合 exiting/entering 模式——需要跳过静态障碍但仍然做 agent 推力。
- 发现：边界 clamp 值必须严格在 NavGrid 可行走区域内。NavGrid 的 AGENT_RADIUS 膨胀使实际可行走边界比场景几何边界小 0.25m。clamp 值还应再缩进一些（约 0.4-0.5m），因为墙壁碰撞体本身还有自己的膨胀。
- 发现：checkStuck 重寻路如果目标本身在不可行走区域（如旧 MEETING_CHAIRS），会形成无限循环。解决方案：(1) 对重寻路目标加随机偏移打破循环 (2) 连续失败 3 次后执行 fallback（idle/强制进入/传送），而非无限重试。
- 教训：exiting 和 entering 模式虽然跳过静态碰撞，但仍然需要 agent-agent 避让——否则两个同时从工位出来的 agent 会穿过彼此。

### 2026-05-07 - Rapier 物理引擎集成到 OfficeScene
- 发现：`getObstacleColliders()` 返回 `{ type, radius? }` 格式，而 `physicsWorld.createObstacleColliders()` 接受 `Obstacle` 接口（字段为 `r` 而非 `radius`）。应直接使用 `OBSTACLES` 常量而非 `getObstacleColliders()` 的返回值。
- 发现：Rapier 的 `KinematicPositionBased` 刚体碰撞后不会被自动推开，`step()` 仅通过 `contactPairsWith` 报告 `collided` 布尔值，不提供碰撞法线或穿透深度。需要在调用方自行实现推出/滑动逻辑。
- 发现：`physicsWorld.step()` 在未初始化时安全返回空 Map，`setAgentPosition` 在 agent 未注册时静默返回——可以安全地在 `init()` 完成前运行 animate 循环。
- 教训：集成物理引擎时，先确认 Kinematic 刚体的碰撞响应行为——Rapier 不会自动推出 Kinematic 体，需要手动实现碰撞解决（滑动、回退等）。

### 2026-05-07 - A* 寻路集成到 OfficeScene 行为状态机
- 发现：`AgentBehavior` 接口中新增 `PathNode` 类型引用时，不能仅用 re-export（`export type { PathNode } from './pathfinding'`），因为在同一个文件的 interface 中使用时 TS 会报 "Cannot find name" 错误。必须在文件顶部 `import type { PathNode } from './pathfinding'`。
- 发现：5 种行走状态（exiting/walking/walking_home/entering/walking_to_meeting）的移动逻辑高度相似——每个都需要"获取当前目标 -> 前进路径点 -> 物理移动"三步。抽取出 `getCurrentPathTarget` 和 `advancePath` 两个辅助方法避免大量重复代码。
- 发现：`stuckFrames` 机制在 A* 寻路下不再需要，但保留宽松总超时（60 秒）作为安全阀——路径异常或极端拥堵时仍需兜底。`repathTimer`（2.5 秒）用于动态障碍物处理，不要每帧都调用 findPath（性能问题）。
- 教训：修改多个行走状态时，每个状态的进入/退出/超时路径都必须调用 requestPath，否则 agent 会在某些路径上退化为直线移动。用 Grep 确认所有 `mode = 'xxx'` 赋值处都配套了 requestPath 调用。

### 2026-05-07 - 代码审查 Bug 修复（会议寻路/碰撞滑动/物理降级）
- 发现：`stand_up` 状态是多个流程的共享过渡态（正常休闲、返回工位、会议召集），修改其完成分支时必须考虑所有使用场景。原始代码中 `startMeeting()` 复用了 `stand_up` 动画，但完成分支没有检查会议标志，导致会议流程断裂。
- 发现：Rapier `contactPairsWith` 的碰撞结果是上一帧的，当前帧无法在同一帧内判断单轴滑动是否也碰撞。因此标准的"先全量 -> X轴 -> Z轴 -> 停留"滑动算法在当前架构下不可行。采用交替轴策略（通过 `slideAxis` 字段在 agent 状态中记录）是对角线碰撞的务实解决方案。
- 发现：`moveWithPhysics` 函数签名变更时，5 个调用点虽然行内容几乎相同但缩进/上下文不同，`Edit` 的 `replace_all` 无法一次全部替换。需要包含后续 case 标签作为唯一上下文来逐个定位。
- 教训：修改 `moveWithPhysics` 等内部闭包函数签名时，先用 Grep 列出所有调用点，逐一确认替换完成后再做类型检查。

### 2026-05-07 - 修复穿模和转圈根因（castShape + 旋转平滑）
- 发现：Rapier 0.12 的 `World.castShape` API 签名为 `(shapePos, shapeRot, shapeVel, shape, maxToi, stopAtPenetration, filterFlags?, filterGroups?, filterExcludeCollider?, filterExcludeRigidBody?, filterPredicate?)`。注意 `filterExcludeCollider` 接收 `Collider` 对象（不是 handle），`filterExcludeRigidBody` 接收 `RigidBody` 对象。
- 发现：`Collider.shape` 属性可以直接返回 `Shape` 对象，传给 `World.castShape` 不需要手动创建新 shape。`ShapeColliderTOI.normal1` 是 cast shape 的局部空间法线，因为 Agent 胶囊体无旋转，所以等于世界空间法线。
- 发现：KinematicPositionBased 刚体的"先移动后检测"模式天然导致穿模——必须改为"先 castShape 检测后移动"。滑动方向应基于碰撞法线切线（`(-normalZ, normalX)` 旋转90度），而非盲目分轴。分轴滑动在法线不沿坐标轴对齐时会将 Agent 推向墙壁而非沿墙滑行。
- 发现：旋转基于实际位移方向（`Math.atan2(mdx, mdz)`）时，碰撞滑动会改变位移方向导致旋转抖动/转圈。改用目标方向 + angular lerp（速度 6 rad/s）可完全消除此问题。
- 发现：到达距离 0.15m 太小（碰撞使 Agent 无法靠近到该范围内），增大到 0.35m 后路径点到达变得顺畅。固定 2.5s 重寻路在路径正常时浪费计算且新旧路径可能不一致导致方向抖动，改为卡住检测（位移 < 0.01m 持续 1.5s）才触发重寻路。
- 教训：物理碰撞解决算法的设计必须先理解物理引擎的能力边界——Rapier 的 `castShape` 提供了精确的扫掠检测和法线信息，比 `contactPairsWith` 的布尔碰撞结果有用得多。

### 2026-05-07 - 修复 Agent 原地踏步无法移动（stopAtPenetration 根因）
- 发现：Rapier `castShape` 的 `stopAtPenetration` 参数是控制穿透行为的关键开关。设为 `true` 时，如果 shape 已经和某个 collider 重叠，castShape 立刻返回 `toi=0`，这意味着 Agent 在穿透状态下无法沿任何方向移动。设为 `false` 时，castShape 会跳过初始穿透，继续投射到"出口"方向上的下一个碰撞点，允许 Agent 逐步移出穿透区域。
- 发现：Agent 的 sitting 位置（petPos）和椅子碰撞体（circle r=0.22）有 2-4cm 的重叠。例如 planner 的 petPos(1.40, 0.53) 与椅子碰撞体中心(1.58, 0.44) 的距离为 0.20m，小于椅子半径 0.22m。在 stand_up -> walking 转换时 Agent 从 Y=SIT_BODY_Y(0.22) 升到 Y=STAND_Y(0.40)，此时胶囊体与椅子碰撞体（Y=0.50, halfH=0.25）有 Y 方向重叠，触发穿透。
- 教训：当 Agent 初始位置在碰撞体内部（如坐在椅子上、站在桌子旁）时，物理引擎的移动函数必须有穿透逃逸机制。`stopAtPenetration=false` 是最简洁的方案，让 castShape 在穿透时不阻断移动。同时保留法线方向推开作为深层穿透的安全网。

### 2026-05-07 - 彻底放弃 Rapier castShape 改用简单几何碰撞
- 发现：Rapier 的 castShape 在 Agent 和障碍物有初始重叠时行为不可靠——stopAtPenetration=true 导致 distance=0 无法移动，stopAtPenetration=false 忽略碰撞直接穿过。根本原因是 castShape 设计用于"扫掠检测"（检测路径上的碰撞），而非处理已存在的穿透。Agent 从工位站起来时必然与椅子碰撞体重叠，这是该场景的固有特性。
- 发现：简单几何碰撞（圆-距离检查 + 矩形-膨胀AABB检查 + 迭代推出）完全足够。`obstacles.ts` 中原本已有 `moveWithAvoidance` 函数实现了相同思路，新增的 `resolveCollision` 更简洁（只做推出，不需要滑动方向计算）。`moveWithPhysics` 从 80+ 行简化为 6 行。
- 教训：不要过度依赖物理引擎的复杂 API。对于 2D 俯视角的简单碰撞场景（圆+矩形障碍物），手写几何碰撞比物理引擎更可靠、更可预测、更易调试。物理引擎更适合需要真实物理模拟（重力、弹跳、摩擦力）的场景。

### 2026-05-07 - Agent-Agent 互穿 + 穿模修复 v2
- 发现：`resolveCollision()` 只检查静态障碍物不感知其他 agent，是互穿的根本原因。即使有后置的 agent-agent 分离逻辑，推力系数 0.3（30% 重叠量）不足以阻止两个对向行走的 agent——每帧推出 30% 下一帧又靠近，形成持续穿透。
- 发现：agent-agent 分离逻辑必须区分双方是否移动中。sitting/working 的 agent 不应被推离工位（它们的 position 是由 homePos 锁定的），只有 walking/idle_standing 等移动状态的 agent 才应被推开。
- 发现：`exiting` 和 `entering` 状态同样会移动，但旧代码的 mode 过滤条件遗漏了这两个状态，导致处于退出/进入工位过程的 agent 不参与避让。
- 教训：碰撞系统的 agent 避让应分两层——(1) `resolveCollision` 中的预防层（移动前检测，避免走到其他 agent 身上）+ (2) animate 循环末尾的修正层（处理同一帧两个 agent 同时移动导致的残余重叠）。两层必须使用一致的最小间距参数（0.60m）。

### 2026-05-07 - 三阶段碰撞检测重写（二分法扫描+滑动+避让）
- 发现：旧 resolveCollision 只检测目标"点"碰撞，不检测移动路径。当 agent 起点在碰撞体内（如刚从椅子上站起），"推出"逻辑不知道 agent 想往哪走，可能推向相反方向。二分法扫描（sweepMove）沿移动方向逐步推进，自然处理了"从碰撞体往外走"的场景——如果方向是往外的，lo 会一直增长到 hi。
- 发现：二分法在起点碰撞时的行为——lo=0 处 isColliding(fromX, fromZ) = true，但由于 sweepMove 在二分法前先做 escapeCollision 逃逸，实际不会从碰撞位置开始扫描。逃逸逻辑使用 8 方向 + 递增步长（0.08->0.30），比固定方向推出更可靠。
- 发现：Phase B 墙面滑动的"选更远轴"策略在 L 型桌角（两个矩形共享一个角）可能仍然不完美——理想做法是沿碰撞法线切线滑动。但 axis-separated 滑动在实践中足够好（agent 的 stuck detection + repath 会处理剩余情况）。
- 发现：Phase C agent-agent 避让推出前必须验证目标位置不在静态障碍物内，否则推出可能把 agent 推进桌子/墙壁。旧代码没有这个检查。
- 教训：agent-agent 避让不应再在 animate 末尾做二次分离——resolveCollision 内的 Phase C 已经处理了，animate 末尾的分离逻辑会与 Phase C 冲突（一个推一个拉导致振荡）。统一在 resolveCollision 中处理更可靠。

### 2026-05-07 - 两簇工位间中间 Agent 走不出来（EXIT_POINTS 落在碰撞体内）
- 发现：两簇工位的 desk_arm 碰撞体膨胀后几乎在 x=0 处相遇——planner_arm 膨胀到 x=[0.05,1.11]，L_planner_arm 膨胀到 x=[-1.11,-0.05]，间隙仅 0.10m，而 Agent 半径 0.25m 需要 0.50m 通道。原 EXIT_POINTS 用 1.0m 横向偏移，对内侧 Agent（planner、scaffold、reviewer）恰好将出口设在这个不可通行间隙内。
- 发现：左簇的"内侧"判断比右簇复杂。右簇 exitDir=-1 表示内侧（朝向间隙），左簇 exitDir=+1 表示内侧（因为左簇中心 x=-2.0，内侧 Agent x=-1.40 > -2.0）。用 `exitDir` 符号判断内侧不可靠，改用 `|lat2x| < 1.2`（横向偏移后的 x 绝对值）更准确。
- 发现：EXIT_POINTS 计算时机在模块加载时（IIFE），此时障碍物数据尚未构建，无法做实际碰撞检查。改用距离阈值（1.2m）作为启发式判断，配合已知的开阔走廊坐标（z=-0.3）。
- 教训：布局空间数据变更时（工位位置、碰撞体尺寸），必须用 Python/计算器重新验证 EXIT_POINTS 是否仍在碰撞体外。NavGrid 的 AGENT_RADIUS 膨胀会使实际不可通行区域比视觉上大得多。

### 2026-05-07 - 工位集群四角卡人（多圆碰撞体间隙陷阱）
- 发现：4 个工位 + 隔板 + 分隔线用 26 个圆形碰撞体表示时，相邻圆形之间存在 0.04~0.54m 的物理间隙。Agent 在 exiting 模式（跳过碰撞）穿过集群边界后，可能落入两个圆形碰撞体之间的间隙。walking 模式下 resolveCollision 在多个碰撞体间反复推出，Agent 永远无法逃脱。
- 发现：椅子碰撞体位于集群碰撞体内部，是冗余的——外部 Agent 无法到达椅子（必须先穿过集群碰撞体）。移除椅子碰撞体不影响碰撞逻辑。
- 教训：多个小碰撞体拼合时，间隙是 Agent 卡住的根因。对于密集碰撞区域（如工位集群），用一个大的矩形碰撞体覆盖整块区域比多个小圆形更可靠。碰撞体数量从 63 降到 13，也显著提升碰撞检测性能。

### 2026-05-07 - 碰撞体形状改为圆形 + A* 路径终点不可行走 bug
- 发现：工位集群的桌子/桌臂使用矩形碰撞体时，Agent 在拐角处容易卡住（矩形角是 90 度死角，Agent 无法沿弧线滑过）。改为圆形碰撞体（r=0.34，面积略大于原矩形）后，碰撞推出方向更连续，Agent 在拐角处能自然滑过。
- 发现：`findPath()` 中 `reconstructPath()` 的最后一个路径节点始终使用原始 `endX/endZ`，即使目标点在膨胀碰撞区内已被 `nearestWalkable()` 调整到其他格子。这导致路径最后一段指向不可行走区域，Agent 走到碰撞体边缘后永远无法"到达"路径终点，只能靠 60 秒超时兜底。修复：记录 `adjustedEndX/adjustedEndZ`，当终点不可行走时使用调整后的可行走格子中心作为路径终点。
- 教训：A* 寻路的"终点调整"必须贯穿到路径重建阶段——仅调整搜索目标格子但路径输出仍用原始坐标，等于把调整结果丢弃了。修改 findPath 后应验证路径最后一个节点是否确实可达。

### 2026-05-07 - NavGrid 边缘墙壁碰撞体导致突出不可通行区域
- 发现：NavGrid 的 buildNavGrid() 同时使用两套边缘阻挡：(1) obstacle 碰撞体膨胀（墙壁 hw=0.3 膨胀到 0.55）和 (2) 边界检查（AGENT_RADIUS=0.25）。墙壁碰撞体位于 x=+-7.0，膨胀后向内延伸到 x=+-6.45，超出边界检查的 x=+-7.25 达 0.8m，形成 NavGrid 左右边缘 3 格宽的额外不可通行条带。
- 发现：后墙碰撞体（z=-5.2, hd=0.15）完全在 NavGrid 后面（NavGrid 从 z=-4.5 开始），对 NavGrid 没有影响。前边（+Z 方向）没有墙壁碰撞体。因此四条边的不可通行宽度不对称：上下各 1 行（0.25m），左右各 4 列（1.0m）。
- 教训：NavGrid 的边缘阻挡应只依赖边界检查，墙壁碰撞体仅供 resolveCollision() 实时碰撞使用。给 Obstacle 接口加 wall?: boolean 标志，在 buildNavGrid 中跳过带该标志的障碍物，即可消除 NavGrid 边缘突出而保留碰撞功能。

### 2026-05-07 - 统一 AGENT_RADIUS + 修复靠墙区域不可行走
- 发现：项目中 AGENT_RADIUS 在 5 个文件中分别定义，存在三套不同值（0.12/0.18/0.25）。pathfinding.ts 用 0.18（NavGrid 膨胀），OfficeScene.ts 用 0.25（实时碰撞），physics.ts 用 0.12（Rapier 胶囊）。这导致 NavGrid 认为可行走的区域在实时碰撞中被阻止（NavGrid 膨胀 0.18 但碰撞用 0.25，Agent 走到 NavGrid 边缘附近时被碰撞系统挡回）。
- 发现：obstacles.ts 的边界 clamp 值（X: [-6.6, 6.6], Z: [-3.9, 4.2]）是按 AGENT_RADIUS=0.25 计算的旧值，大量缩进了可行走区域。改为基于墙壁碰撞体内边缘 + AGENT_RADIUS(0.18) 动态计算后，X 方向可行走范围扩大约 0.8m（两侧各 0.4m），Z 负方向扩大约 1.0m。
- 教训：所有碰撞相关半径必须定义在一个地方（constants.ts），其他文件 import 使用。NavGrid 膨胀半径和实时碰撞半径必须一致，否则会出现"NavGrid 显示可行走但实际走不过去"的问题。Rapier 物理引擎的 3D 胶囊半径是独立的（0.12m），应命名为 PHYSICS_AGENT_RADIUS 避免混淆。

### 2026-05-07 - NavGrid 膨胀量需大于实际碰撞半径
- 发现：即使 NavGrid 膨胀半径和实际碰撞半径完全一致（都是 AGENT_RADIUS=0.18m），仍然会出现"NavGrid 认为能通过但 Agent 走不过去"的问题。根因是 NavGrid 的离散化（CELL_SIZE=0.25m）：两个相邻格子都标记为"可通行"时，它们之间的实际通道宽度可能不够 Agent 直径（0.36m）。此外 A* 路径简化（reconstructPath 只保留转折点）和对角线移动（跨距 0.354m）也加剧了这个问题。
- 发现：解决方案是让 NavGrid 膨胀半径（NAV_INFLATION=0.28m）大于实际碰撞半径（AGENT_RADIUS=0.18m），差值 0.10m 作为安全余量。这样 NavGrid 只在通道宽度 > 0.56m 时才标记为可通行，确保 Agent 实际能通过。碰撞检测仍用 AGENT_RADIUS，Agent 在 NavGrid 规划出的路径上有 0.10m/侧 的缓冲空间。
- 教训：NavGrid 膨胀半径不应等于实际碰撞半径，而应比碰撞半径大 CELL_SIZE 的一半左右（0.10~0.15m），以补偿网格离散化和路径简化带来的精度损失。这两个值应分开定义：AGENT_RADIUS 用于碰撞检测，NAV_INFLATION 用于 NavGrid 膨胀。

### 2026-05-07 - 矩形碰撞体角落推出方向修复（Agent 卡尖角问题）
- 发现：`escapeMultiBody` 原本只处理 `count >= 2`（多碰撞体挤压），导致 Agent 被单个矩形碰撞体卡住时直接返回 null，fallback 到 16 方向罗盘搜索。罗盘搜索的步长 0.08m 从尖角位置无法逃出（对角方向步进不够远）。
- 发现：矩形碰撞体的 Circle vs AABB 检测中，当 Agent 中心恰好在矩形角点外部（dist 接近 0 但不在矩形内部）时，原代码缺少处理分支——只有 `dist > 0.001`（正常推出）和 `dist <= 0.001 && 在矩形内部`（轴向推出）两个分支，角点外部的边界情况被遗漏，penetration 为 0 不计入推力。
- 发现：修复方案不需要添加辅助圆形碰撞体（"圆角倒角"方案），只需改进推出方向：新增第三分支处理角点外部情况，沿对角方向推出；同时将 `count >= 2` 改为 `count >= 1` 使单碰撞体卡角也能通过 escapeMultiBody 解决。
- 教训：碰撞推出算法要覆盖所有几何边界情况——特别是"Agent 恰好在障碍物几何特征点（角、边中点）"时。圆 vs AABB 碰撞有三种拓扑位置：内部、边缘外部、角点外部，每种都需要独立的推出方向计算。

### 2026-05-07 - 用圆角矩形替代"矩形+4小圆"碰撞方案
- 发现：之前的桌子碰撞用 1 个矩形 + 4 个 r=0.12 的小圆模拟圆角，但小圆之间有间隙（矩形直边区域无圆角覆盖），不够精确。改为在 Obstacle 接口新增 `cr`（corner radius）字段，直接在碰撞检测中支持圆角矩形，效果更好。
- 发现：圆角矩形的碰撞检测可以分解为三个区域：(1) 左右直边区（ax <= innerHw），距离 = rhd - az；(2) 上下直边区（az <= innerHd），距离 = rhw - ax；(3) 四角圆弧区（ax > innerHw && az > innerHd），距离 = 角弧心到圆心的距离 - cr。cr=0 时退化为标准 AABB 检测。
- 发现：Rapier 物理引擎原生支持圆角立方体：`RAPIER.ColliderDesc.roundCuboid(hw, halfH, hd, cr)`，无需手动拼接。2D 碰撞检测和 3D Rapier 碰撞体都能用同一个 `cr` 值。
- 发现：NavGrid 的 `markRect` 不需要改——矩形膨胀 NAV_INFLATION(0.28) 后圆角(0.12) 的影响已被覆盖，圆角导致的额外可通行区域不超过 0.12m，远小于安全余量。
- 教训：碰撞形状优化可以同时在两个层面进行：2D 自定义碰撞（isColliding/escapeMultiBody）和 3D 物理引擎（Rapier roundCuboid），两者应使用相同的几何参数。

### 2026-05-19 - 前端错误处理和实时刷新改进
- 发现：项目中存在大量 `catch { /* ignore */ }` 模式，导致 API 调用失败时用户无感知。统一改为 `ElMessage.error()` 提示用户，非关键操作（如加载最近任务列表）降级为 `console.warn()`。
- 发现：`ElMessageBox.confirm` 在用户点击取消时抛出字符串 `'cancel'`（不是 Error 对象），catch 块中需用 `if (e === 'cancel' || e?.message === 'cancel') return` 区分用户取消和 API 错误。
- 发现：DashboardView 原有硬编码的 agents 数组（7 个假数据），应改为调用 `fetchAgents()` API 获取真实数据。AgentInfo 类型的 `status` 字段值为 `'working'` 表示运行中（不是布尔值 `running`）。
- 发现：`TaskResultSummary` 原有 4 个布尔字段（plan/code_fe/code_be/commit），扩展为 6 步流水线（规划/骨架/编码/验证/修复/提交）时，新增 `scaffold`/`verify`/`fix` 三个可选字段，使用 `??` 运算符做降级映射（如 `r.scaffold ?? r.code_fe`），保证旧数据兼容。
- 教训：WebSocket 推送 + 轮询 fallback 是实时刷新的标准模式。wsTasks watch 应无条件更新（移除 `if (newTasks.length > 0)` 条件），因为 WS 推送可能携带空数组表示"所有任务已清空"。轮询间隔 30 秒是合理平衡。
