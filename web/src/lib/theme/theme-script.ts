/**
 * Runs before paint so the document is never briefly the wrong theme or palette.
 *
 * Resolution order, matching the ThemeContext:
 *   1. a saved preference in localStorage
 *   2. the OS preference (`prefers-color-scheme`)
 *   3. `light` — the studio look is the product's default
 *   Palette defaults to `brass` (Nordic Craft & Brass), switchable to `cobalt`, `emerald`, or `mono`.
 */
export const themeInitScript = `(function(){try{
var KEY='nordic-omni-theme';
var PKEY='nordic-omni-palette';
var saved=null;
var psaved=null;
try{saved=localStorage.getItem(KEY);psaved=localStorage.getItem(PKEY);}catch(e){}
var t=(saved==='light'||saved==='dark')
  ?saved
  :(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
var p=(psaved==='brass'||psaved==='cobalt'||psaved==='emerald'||psaved==='volt'||psaved==='vermilion'||psaved==='mono')?psaved:'brass';
var r=document.documentElement;
r.classList.remove('light','dark');
r.classList.add(t);
r.dataset.theme=t;
r.dataset.palette=p;
r.style.colorScheme=t;
}catch(e){}})();`;
