// Which sources the quick read takes: those whose events code can list by itself, from a feed or a list with dates. A web page
// (html, render, json) only gives days for Claude to look at, and some need a browser, so these wait for the full read.
const PAGES = ['html', 'render', 'json'];
export const isQuick = (src) => !PAGES.includes(src.kind);
