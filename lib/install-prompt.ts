/** Runs in <head>, before the page has loaded. The phone makes its offer to
 * install only once, and on a slow phone that is before the rest of the page is
 * ready to hear it. components/install-app.tsx picks it up from window. */
export const CATCH_INSTALL_PROMPT = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__installPrompt=e;window.dispatchEvent(new Event('installprompt'))});window.addEventListener('appinstalled',function(){window.__installPrompt=null;window.dispatchEvent(new Event('installprompt'))})`
