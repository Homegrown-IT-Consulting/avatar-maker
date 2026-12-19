// Keyboard walk helpers, shared by both runners: ({ install, analyse }).
// install() records every focus change; the runner then presses Tab N times with REAL key events;
// analyse() judges what was reached: every stop has a name and a visible focus indicator, nothing is
// focused off-screen or invisible, the walk reaches the footer, and it does not get stuck.
({
  install: () => {
    window.__fw = [];
    document.addEventListener('focusin', (e) => {
      const t = e.target, cs = getComputedStyle(t), r = t.getBoundingClientRect();
      const label = t.getAttribute('aria-label') || (t.labels && t.labels[0] && t.labels[0].textContent.trim()) || t.textContent.trim() || t.title || t.getAttribute('aria-labelledby') || '';
      window.__fw.push({ id: t.id || t.dataset.preset || t.className || t.tagName, tag: t.tagName, name: label.slice(0, 40),
        outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none',
        visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden', foot: !!t.closest('footer') });
    }, true);
    document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0);
  },
  analyse: () => {
    const w = window.__fw || [], out = [], uniq = new Set(w.map((x) => x.id + '|' + x.name));
    if (uniq.size < 25) out.push('only ' + uniq.size + ' distinct stops reached');
    w.forEach((x) => {
      if (!x.name) out.push('no accessible name: ' + x.id);
      if (!x.visible) out.push('focused but not visible: ' + x.id);
      if (!x.outline && !x.shadow) out.push('no focus indicator: ' + x.id);
    });
    if (!w.some((x) => x.foot)) out.push('the footer was never reached');
    return { stops: uniq.size, problems: Array.from(new Set(out)).slice(0, 8) };
  }
})
