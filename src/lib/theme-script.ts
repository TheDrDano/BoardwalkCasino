/** Not in theme.ts: that file is for the browser, and the layouts that need this are not. */
export const THEME_KEY = "theme";

/**
 * Goes in the page's head, so the right colours are there before anything is drawn. From then on
 * `data-theme` on the page is what counts.
 */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}
document.documentElement.dataset.theme=t==="day"||t==="night"?t:matchMedia("(prefers-color-scheme: dark)").matches?"night":"day"})()`;
