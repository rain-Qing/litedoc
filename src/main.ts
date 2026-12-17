import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { applyTheme, resolveInitialTheme } from './core/theme'

// 挂载前先应用主题，避免首帧闪烁
applyTheme(resolveInitialTheme())

createApp(App).mount('#app')