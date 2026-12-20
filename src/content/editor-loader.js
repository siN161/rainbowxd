// Runs on the edit page of a list, before the page's own scripts. Content scripts cannot
// be ES modules themselves, so this stub loads the real one.
import(chrome.runtime.getURL('src/content/editor.js')).catch((error) => {
  console.error('[rainbowxd] could not start', error);
});
