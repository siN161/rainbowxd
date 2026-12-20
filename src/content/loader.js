// Content scripts cannot be ES modules themselves, so this stub loads the real one.
import(chrome.runtime.getURL('src/content/main.js')).catch((error) => {
  console.error('[rainbowxd] could not start', error);
});
