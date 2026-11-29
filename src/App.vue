<script setup>
import { useRoute } from 'vue-router'
import SiteHeader from './components/SiteHeader.vue'
import SiteFooter from './components/SiteFooter.vue'
import './styles/flowviz.css'

const route = useRoute()
</script>

<template>
  <div :class="{ 'visualization-shell': route.path === '/visualization' }">
    <SiteHeader />
    <RouterView />
    <SiteFooter />
    <footer class="egg-footer"></footer>
  </div>
</template>

<style>
.visualization-shell {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  height: 100dvh;
  overflow: clip;
}
.visualization-shell > .site-footer {
  margin-top: 0;
}
.visualization-shell .footer-inner {
  gap: 4px 12px;
  padding-block: clamp(4px, 1dvh, 10px);
}
.visualization-shell .footer-inner p {
  margin-top: 2px;
}
.visualization-shell .footer-right {
  gap: 2px;
}
.visualization-shell > .egg-footer::after {
  padding-block: 4px;
  font-size: 12px;
}
@media (max-width: 650px) {
  .visualization-shell .footer-inner {
    flex-direction: row;
    align-items: center;
    font-size: 12px;
  }
  .visualization-shell .footer-right {
    align-items: flex-end;
    text-align: right;
  }
  .visualization-shell .footer-inner p,
  .visualization-shell .footer-right {
    font-size: 11px;
  }
}
</style>
