import { handleTwitchRedirect } from './auth.js';

// O login da Twitch volta para esta página; o auth.js devolve o usuário para onde ele estava.
handleTwitchRedirect().catch(e => { document.querySelector('#status').textContent = e.message; });
