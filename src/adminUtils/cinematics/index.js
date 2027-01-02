import { createApp } from 'vue'
import Player from './Player.vue'
import '../../../public/styles/theme.css'

export function mountPlayer() {
    document.title = 'Filmové scény · Darkenlight'
    createApp(Player).mount('#appWrapper')
}
