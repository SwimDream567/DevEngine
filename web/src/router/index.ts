/** 路由配置 */

import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      redirect: '/dashboard',
    },
    {
      path: '/dashboard',
      name: 'Dashboard',
      component: () => import('../views/DashboardView.vue'),
      meta: { title: '工作台', icon: 'Monitor' },
    },
    {
      path: '/tasks',
      name: 'Tasks',
      component: () => import('../views/KanbanView.vue'),
      meta: { title: '任务看板', icon: 'Grid' },
    },
    {
      path: '/tasks/:id',
      name: 'TaskDetail',
      component: () => import('../views/TaskDetailView.vue'),
      meta: { title: '任务详情', icon: 'Document' },
    },
    {
      path: '/submit',
      name: 'Submit',
      component: () => import('../views/SubmitView.vue'),
      meta: { title: '提交需求', icon: 'EditPen' },
    },
    {
      path: '/costs',
      name: 'Costs',
      component: () => import('../views/CostView.vue'),
      meta: { title: '资源消耗', icon: 'TrendCharts' },
    },
    {
      path: '/agents',
      name: 'Agents',
      component: () => import('../views/AgentView.vue'),
      meta: { title: 'Agent 状态', icon: 'Cpu' },
    },
    {
      path: '/live',
      name: 'Live',
      component: () => import('../views/LiveView.vue'),
      meta: { title: '协作直播', icon: 'VideoCamera' },
    },
    {
      path: '/scene-editor',
      name: 'SceneEditor',
      component: () => import('../views/SceneEditorView.vue'),
      meta: { title: '场景编辑器', icon: 'SetUp' },
    },
    {
      path: '/pose-editor',
      name: 'PoseEditor',
      component: () => import('../views/PoseEditorView.vue'),
      meta: { title: '动作编辑器', icon: 'Avatar' },
    },
    {
      path: '/settings',
      name: 'Settings',
      component: () => import('../views/SettingsView.vue'),
      meta: { title: '系统设置', icon: 'Setting' },
    },
  ],
})

export default router
