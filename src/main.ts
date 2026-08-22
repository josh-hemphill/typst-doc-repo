import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { startTypstEngineInBackground } from './engines/typst/typst-client';
import { vuetify } from './plugins/vuetify';
import { router } from './router';
import { useRuntimeStore } from './stores/runtime';
import './styles/main.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);
app.use(vuetify);
app.mount('#app');

void useRuntimeStore(pinia).ensureResolved();
startTypstEngineInBackground();
