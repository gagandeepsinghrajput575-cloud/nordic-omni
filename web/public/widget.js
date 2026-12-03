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
  var color = script.getAttribute('data-primary-color') || '#18181B';
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) color = '#18181B';
  var isChatMode = !useContactCall;
  var label = script.getAttribute('data-label') || (isChatMode ? 'Open AI companion chat' : 'Open browser call');
  var greetingText = script.getAttribute('data-greeting') || (isChatMode ? 'Hej! Jeg er din hjælper her på siden — spørg bare!' : '');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var root = document.createElement('div');
  root.id = 'nordic-omni-widget-root';
  root.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;';

  var panel = document.createElement('div');
  panel.id = 'nordic-omni-widget-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', label);
  panel.style.cssText = 'display:none;position:absolute;right:0;bottom:72px;width:390px;max-width:calc(100vw - 32px);height:560px;max-height:calc(100dvh - 108px);overflow:hidden;border-radius:18px;border:1px solid rgba(28,21,18,.14);background:#0F1115;box-shadow:0 20px 60px rgba(0,0,0,.28);opacity:0;transform:translateY(8px) scale(.985);transition:opacity .18s ease,transform .18s ease;';

  var teaser = null;
  if (isChatMode && greetingText) {
    teaser = document.createElement('div');
    teaser.id = 'nordic-omni-widget-teaser';
    teaser.style.cssText = 'position:absolute;right:0;bottom:68px;max-width:260px;padding:10px 30px 10px 14px;border-radius:14px;background:#111318;color:#F8FAFC;border:1px solid rgba(255,255,255,.12);box-shadow:0 12px 32px rgba(0,0,0,.22);font-size:13px;line-height:1.4;cursor:pointer;';
    teaser.textContent = greetingText;

    var teaserClose = document.createElement('button');
    teaserClose.type = 'button';
    teaserClose.setAttribute('aria-label', 'Dismiss greeting');
    teaserClose.textContent = '×';
    teaserClose.style.cssText = 'position:absolute;top:6px;right:8px;border:none;background:transparent;color:rgba(248,250,252,.65);font-size:16px;line-height:1;cursor:pointer;padding:2px;';
    teaserClose.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (teaser) teaser.style.display = 'none';
    });
    teaser.appendChild(teaserClose);
    teaser.addEventListener('click', function () { setOpen(true); });
    root.appendChild(teaser);
  }

  var button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', panel.id);
  button.style.cssText = 'display:flex;align-items:center;justify-content:center;width:56px;height:56px;margin-left:auto;border:none;border-radius:50%;background:' + color + ';color:#fff;cursor:pointer;box-shadow:0 8px 24px rgba(18,22,19,.28);transition:transform .16s ease,filter .16s ease;';

  var chatIcon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var phoneIcon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.35 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
  var closeIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var idleIcon = isChatMode ? chatIcon : phoneIcon;
  button.innerHTML = idleIcon;

  var iframe = null;
  var open = false;
  function ensureFrame() {
    if (iframe) return;
    iframe = document.createElement('iframe');
    iframe.title = label;
    iframe.src = isChatMode
      ? origin + '/embed/' + encodeURIComponent(tenantSlug)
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
    } else {
      panel.style.opacity = '0';
      panel.style.transform = reduceMotion ? 'none' : 'translateY(8px) scale(.985)';
      var hide = function () { if (!open) panel.style.display = 'none'; };
      if (reduceMotion) hide(); else window.setTimeout(hide, 180);
    }
  }
  button.addEventListener('click', function () { setOpen(!open); });
  button.addEventListener('mouseenter', function () { if (!reduceMotion) button.style.transform = 'scale(1.05)'; });
  button.addEventListener('mouseleave', function () { button.style.transform = 'scale(1)'; });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && open) { setOpen(false); button.focus(); }
  });

  root.appendChild(panel);
  root.appendChild(button);
  document.body.appendChild(root);
})();
