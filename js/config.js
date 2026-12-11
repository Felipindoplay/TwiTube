// Preencha com os IDs dos consoles da Twitch e do Google Cloud.
export const CONFIG = {
  TWITCH_CLIENT_ID: 'u3h7ambxbfh502vtb3lkvg84ldp226',
  GOOGLE_CLIENT_ID: '18363074943-trn068n35gtpne165ltho6idp94ph0kg.apps.googleusercontent.com',
  TWITCH_SCOPES: ['user:read:follows', 'chat:read', 'chat:edit'],
  YT_SCOPE: 'https://www.googleapis.com/auth/youtube.readonly',
  // Pasta atual da página, funciona em usuario.github.io/repositorio/ e em localhost
  REDIRECT_URI: location.origin + location.pathname.replace(/[^/]*$/, ''),
  META_CACHE_MS: 7 * 24 * 60 * 60 * 1000,
  LIVE_CACHE_MS: 4 * 60 * 1000,
};
