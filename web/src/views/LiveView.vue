<template>
  <div class="live-view-placeholder" aria-hidden="true"></div>
</template>

<script setup lang="ts">
// Live view overlay is rendered by App.vue at root level for reliable z-stacking.
// This component exists as a route target only.
</script>

<style scoped>
.live-view-placeholder {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
}
</style>
