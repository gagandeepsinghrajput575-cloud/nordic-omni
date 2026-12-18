(function () {
  'use strict';

  if (window.__nordicOmniWidgetLoaded) return;
  window.__nordicOmniWidgetLoaded = true;

  var script = document.currentScript || (function () {
    var scripts = document.getElementsByTagName('script');
    return scripts[scripts.length - 1];
  })();
  if (!script) return;

  var tenantSlug = (script.getAttribute('data-tenant') || '').trim().toLowerCase();
  var contactId = (script.getAttribute('data-contact') || '').trim();
  var mode = (script.getAttribute('data-mode') || '').trim().toLowerCase();
  var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var slugRe = /^[a-z0-9-]{2,80}$/;

  var useContactCall = !slugRe.test(tenantSlug) || mode === 'call';
  if (useContactCall && !uuid.test(contactId)) {
    if (window.console && console.warn) {
      console.warn('[Nordic Omni] widget.js requires data-tenant="<slug>" (for website companion chat) or a valid data-contact UUID.');
    }
    return;
  }

  var origin;
  try { origin = new URL(script.src, window.location.href).origin; } catch (error) { return; }

  // Theme: an explicit data-theme wins, otherwise follow the visitor's OS.
  var themeAttr = (script.getAttribute('data-theme') || '').trim().toLowerCase();
  var prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  var theme = themeAttr === 'light' || themeAttr === 'dark' ? themeAttr : (prefersDark ? 'dark' : 'light');

  // Portal tokens (Nordic Craft & Brass), inlined because this runs on a
  // third-party site with no access to the product stylesheet.
  var palette = theme === 'dark'
    ? {
      surface: '#151618',
      raised: '#1c1e21',
      text: '#f2f1ed',
      muted: '#94928b',
      line: 'rgba(242,241,237,0.12)',
      shadow: '0 24px 64px -16px rgba(0,0,0,0.65), 0 1px 0 rgba(255,255,255,0.04)',
      teaserShadow: '0 12px 32px -8px rgba(0,0,0,0.55), 0 1px 0 rgba(255,255,255,0.04)',
      buttonShadow: '0 10px 28px -8px rgba(0,0,0,0.7)',
    }
    : {
      surface: '#ffffff',
      raised: '#f7f6f3',
      text: '#141413',
      muted: '#615f59',
      line: '#e3e0d9',
      shadow: '0 24px 64px -24px rgba(20,20,19,0.35), 0 2px 6px rgba(20,20,19,0.06)',
      teaserShadow: '0 12px 32px -12px rgba(20,20,19,0.28), 0 1px 3px rgba(20,20,19,0.06)',
      buttonShadow: '0 10px 24px -10px rgba(20,20,19,0.45)',
    };

  var defaultAccent = theme === 'dark' ? '#e08256' : '#a84323';
  var color = script.getAttribute('data-primary-color') || defaultAccent;
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) color = defaultAccent;

  function hexToRgb(hex) {
    var clean = hex.replace('#', '');
    if (clean.length === 3) clean = clean.charAt(0) + clean.charAt(0) + clean.charAt(1) + clean.charAt(1) + clean.charAt(2) + clean.charAt(2);
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  }
  function channel(value) {
    var c = value / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function luminance(rgb) {
    return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  }
  function contrast(a, b) {
    var high = Math.max(a, b);
    var low = Math.min(a, b);
    return (high + 0.05) / (low + 0.05);
  }
  // Pick the label ink that actually reads on the tenant's brand colour.
  function readableInk(hex) {
    var l = luminance(hexToRgb(hex));
    var onWhite = contrast(l, 1);
    var onInk = contrast(l, luminance([20, 20, 19]));
    return onWhite >= onInk ? '#ffffff' : '#141413';
  }

  var ink = readableInk(color);
  var fontStack = '"Satoshi","Inter Variable",Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
  var isChatMode = !useContactCall;
  var label = script.getAttribute('data-label') || (isChatMode ? 'Open AI companion chat' : 'Open browser call');
  var greetingText = script.getAttribute('data-greeting') || (isChatMode ? 'Hej! Jeg er din hjælper her på siden — spørg bare!' : '');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var style = document.createElement('style');
  style.textContent =
    '#nordic-omni-widget-root button{-webkit-tap-highlight-color:transparent;}' +
    '#nordic-omni-widget-root button:focus-visible{outline:2px solid ' + color + ';outline-offset:3px;}' +
    '@media (prefers-reduced-motion: reduce){#nordic-omni-widget-root *{transition:none !important;}}';
  document.head.appendChild(style);

  var root = document.createElement('div');
  root.id = 'nordic-omni-widget-root';
  root.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;font-family:' + fontStack + ';color-scheme:' + theme + ';';

  var panel = document.createElement('div');
  panel.id = 'nordic-omni-widget-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', label);
  panel.setAttribute('tabindex', '-1');
  panel.style.cssText = 'display:none;position:absolute;right:0;bottom:72px;width:390px;max-width:calc(100vw - 32px);height:560px;max-height:calc(100dvh - 108px);overflow:hidden;border-radius:20px;border:1px solid ' + palette.line + ';background:' + palette.surface + ';box-shadow:' + palette.shadow + ';opacity:0;transform:translateY(8px) scale(.985);transition:opacity .18s ease,transform .18s ease;';

  var teaser = null;
  if (isChatMode && greetingText) {
    teaser = document.createElement('div');
    teaser.id = 'nordic-omni-widget-teaser';
    teaser.style.cssText = 'position:absolute;right:0;bottom:68px;max-width:260px;border-radius:16px;background:' + palette.raised + ';color:' + palette.text + ';border:1px solid ' + palette.line + ';box-shadow:' + palette.teaserShadow + ';';

    var teaserOpen = document.createElement('button');
    teaserOpen.type = 'button';
    teaserOpen.setAttribute('aria-label', 'Open AI companion chat');
    teaserOpen.style.cssText = 'display:block;width:100%;padding:11px 30px 11px 14px;border:none;border-radius:16px;background:transparent;color:inherit;font:inherit;font-size:13px;line-height:1.45;text-align:left;cursor:pointer;';
    teaserOpen.textContent = greetingText;
    teaserOpen.addEventListener('click', function () { setOpen(true); });

    var teaserClose = document.createElement('button');
    teaserClose.type = 'button';
    teaserClose.setAttribute('aria-label', 'Dismiss greeting');
    teaserClose.textContent = '×';
    teaserClose.style.cssText = 'position:absolute;top:6px;right:8px;border:none;background:transparent;color:' + palette.muted + ';font-size:16px;line-height:1;cursor:pointer;padding:2px;';
    teaserClose.addEventListener('click', function () {
      if (teaser) teaser.style.display = 'none';
    });

    teaser.appendChild(teaserOpen);
    teaser.appendChild(teaserClose);
    root.appendChild(teaser);
  }

  var button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', panel.id);
  button.style.cssText = 'display:flex;align-items:center;justify-content:center;width:56px;height:56px;margin-left:auto;border:none;border-radius:50%;background:' + color + ';color:' + ink + ';cursor:pointer;box-shadow:' + palette.buttonShadow + ';transition:transform .16s ease,filter .16s ease;';

  var chatIcon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var phoneIcon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.35 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
  var closeIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var idleIcon = isChatMode ? chatIcon : phoneIcon;
  button.innerHTML = idleIcon;

  var iframe = null;
  var open = false;
  var focusableSelector = 'a[href],area[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,object,embed,[tabindex]:not([tabindex="-1"]),[contenteditable]';
  function panelFocusables() {
    var nodes = panel.querySelectorAll(focusableSelector);
    return Array.prototype.filter.call(nodes, function (node) {
      return node === iframe || node.getClientRects().length > 0;
    });
  }
  function ensureFrame() {
    if (iframe) return;
    iframe = document.createElement('iframe');
    iframe.title = label;
    iframe.src = isChatMode
      ? origin + '/embed/' + encodeURIComponent(tenantSlug) + '?theme=' + encodeURIComponent(theme) + '&accent=' + encodeURIComponent(color)
      : origin + '/call/' + encodeURIComponent(contactId) + '?embed=1';
    iframe.allow = isChatMode ? 'clipboard-write' : 'microphone; autoplay';
    iframe.loading = 'lazy';
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
    panel.appendChild(iframe);
  }
  function setOpen(next) {
    open = next;
    if (next && teaser) teaser.style.display = 'none';
    button.setAttribute('aria-expanded', next ? 'true' : 'false');
    button.setAttribute('aria-label', next ? 'Close assistant' : label);
    button.innerHTML = next ? closeIcon : idleIcon;
    if (next) {
      ensureFrame();
      panel.style.display = 'block';
      requestAnimationFrame(function () { panel.style.opacity = '1'; panel.style.transform = 'translateY(0) scale(1)'; });
      panel.focus();
    } else {
      if (panel.contains(document.activeElement)) button.focus();
      panel.style.opacity = '0';
      panel.style.transform = reduceMotion ? 'none' : 'translateY(8px) scale(.985)';
      var hide = function () { if (!open) panel.style.display = 'none'; };
      if (reduceMotion) hide(); else window.setTimeout(hide, 180);
    }
  }
  button.addEventListener('click', function () { setOpen(!open); });
  button.addEventListener('mouseenter', function () { if (!reduceMotion) button.style.transform = 'scale(1.05)'; });
  button.addEventListener('mouseleave', function () { button.style.transform = 'scale(1)'; });
  panel.addEventListener('keydown', function (event) {
    if (!open || event.key !== 'Tab') return;
    var items = panelFocusables();
    if (!items.length) { event.preventDefault(); panel.focus(); return; }
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || document.activeElement === panel) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && open) { setOpen(false); button.focus(); }
  });

  root.appendChild(panel);
  root.appendChild(button);
  document.body.appendChild(root);
})();
