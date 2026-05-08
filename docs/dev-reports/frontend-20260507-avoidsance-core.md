# 前端开发报告 - 2026-05-07

## 完成的任务

1. **be-1: 前瞻碰撞预测函数 (predictCollision)**
   - 修改文件：`D:\code\DevEngine\web\src\scene\obstacles.ts`
   - 实现内容：在 `checkHeadOnConflict` 之后新增 `predictCollision` 函数，基于 AVOIDANCE_LOOKAHEAD_DIST(0.72) 前瞻检测移动方向上是否有其他 Agent。使用方向投影(dot product)判断是否在前方，用叉积(cross product)计算垂直距离判断是否在碰撞线上。
   - 验证方式：编译通过（vite build + vue-tsc 无新增错误）

2. **be-2: 优先级计算函数 (computePriority)**
   - 修改文件：`D:\code\DevEngine\web\src\scene\obstacles.ts`
   - 实现内容：基于 Agent mode（walking_home/walking_to_meeting=2, walking/exiting/entering=1, idle_standing=0）、key 字母序（< 'm' 加 0.5）、连续让路次数（>=3 加 3）计算优先级。高优先级 Agent 不需要让路。
   - 验证方式：编译通过

3. **be-3: 让路方向计算函数 (computeYieldDirection)**
   - 修改文件：`D:\code\DevEngine\web\src\scene\obstacles.ts`
   - 实现内容：计算垂直于移动方向的侧向偏移，key 比较（myKey < threatKey）决定左右，混合远离威胁方向（70% 垂直 + 30% 远离）产生更自然的避让轨迹。偏移量使用 AVOIDANCE_YIELD_OFFSET(0.4)。
   - 验证方式：编译通过

4. **be-4: 重构 resolveCollision 集成主动避让**
   - 修改文件：`D:\code\DevEngine\web\src\scene\obstacles.ts`
   - 实现内容：`resolveCollision` 新增 `myMode?: string` 和 `yieldCount?: number` 参数。Phase 0 替换为：先 `predictCollision` 前瞻预测，若预测到碰撞则用 `computePriority` 比较优先级决定谁让路；若未预测到碰撞则用原有 `checkHeadOnConflict` 作为兜底。
   - 验证方式：编译通过

5. **be-5: 接近减速逻辑**
   - 修改文件：`D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：在 `moveWithPhysics` 中添加速度衰减逻辑。遍历其他 Agent 找最近距离，若在 AVOIDANCE_SLOW_RANGE(1.0) 内则按比例减速（最低 AVOIDANCE_MIN_SPEED_RATIO=0.2）。exiting/entering 模式不减速。`_behavior` 参数改为 `behavior`（去掉下划线，因为需要读取 mode 和 yieldCount）。
   - 验证方式：编译通过

6. **be-6: 传递 Agent mode 和 yieldCount**
   - 修改文件：`D:\code\DevEngine\web\src\scene\behavior.ts`, `D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：在 `AgentBehavior` 接口新增 `yieldCount?: number` 和 `repathCount?: number` 字段。在 walking、walking_home、walking_to_meeting 三种状态的 `moveWithPhysics` 调用之后添加 yieldCount 管理逻辑：移动方向与原始方向偏差大（dot < 0.5）时 yieldCount++，成功朝目标移动（dot > 0.8）时 yieldCount=0。resolveCollision 调用传入 behavior.mode 和 yieldCount。
   - 验证方式：编译通过

7. **be-8: requestPath 中传入其他 Agent 位置**
   - 修改文件：`D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：`requestPath` 方法收集 3.0m 范围内其他 Agent 位置作为 dynamicObstacles 传给 findPath。使用条件判断 `dynamicObs.length > 0 ? dynamicObs : undefined` 兼容 be-7 未完成的情况（findPath 还不支持第 6 个参数时会忽略 undefined）。
   - 验证方式：编译通过

8. **be-9: 改进 checkStuck 和 repathOrFallback**
   - 修改文件：`D:\code\DevEngine\web\src\scene\OfficeScene.ts`
   - 实现内容：
     - `checkStuck`：改为基于目标方向的有效位移（投影位移），阈值从 0.01 降到 0.005，更精确检测"朝目标方向没进展"的情况。
     - `repathOrFallback`：改为三级渐进策略——初始失败用 0.5m jitter，第 2 次用 1.0m jitter，第 3 次放弃当前目标重新选一个休闲目标（而非 idle_standing）。
   - 验证方式：编译通过

9. **be-10: 紧急恢复机制增强**
   - 修改文件：`D:\code\DevEngine\web\src\scene\obstacles.ts`
   - 实现内容：在 `escapeCollision` 的 16 方向搜索 + 递归加倍之后、`return null` 之前，新增"远离碰撞障碍物质心"策略。计算所有碰撞障碍物的质心，沿远离质心方向尝试 0.3m 和 0.6m 两个距离的逃逸。
   - 验证方式：编译通过

## 遇到的问题

1. **constants.ts 新常量可能未就绪**：be-0 由另一个 Agent 并行处理，编译时 AVOIDANCE_* 常量已存在所以导入成功。如果编译报错需要改用字面量数值。
2. **findPath 签名兼容性**：be-7 的 findPath 签名变更（新增 dynamicObstacles 参数）可能未完成。代码使用条件传参 `dynamicObs.length > 0 ? dynamicObs : undefined` 兼容两种情况。

## 待验证

1. 手动运行场景，观察多个 Agent 同时行走时是否主动避让（不会迎面碰撞后卡住）
2. 验证接近减速效果：Agent 接近另一个 Agent 时速度是否降低
3. 验证让路优先级：连续让路 3 次以上的 Agent 是否获得优先通过权
4. 验证 stuck 检测改进：使用有效位移后，Agent 被侧面推着走时是否会误判为 stuck
5. 验证紧急逃逸：Agent 被多个碰撞体夹住时是否能通过质心逃逸策略脱困
6. be-7 完成后，验证 requestPath 的 dynamicObs 传参是否生效
