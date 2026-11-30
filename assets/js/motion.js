(function () {
  'use strict';

  var REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

  function prefersReduced() {
    return !!(window.matchMedia && window.matchMedia(REDUCED_QUERY).matches);
  }

  window.PyMotion = {
    prefersReduced: prefersReduced,
    reduced: prefersReduced
  };

  document.documentElement.classList.add('js-enabled');

  if (window.matchMedia) {
    var mq = window.matchMedia(REDUCED_QUERY);
    mq.addEventListener('change', function () {
      document.documentElement.classList.toggle('reduced-motion', mq.matches);
    });
    document.documentElement.classList.toggle('reduced-motion', mq.matches);
  }

  var observer = null;

  function getDelay(el, index) {
    var custom = el.getAttribute('data-reveal-delay');
    if (custom !== null) return parseInt(custom, 10) || 0;
    var parent = el.closest('[data-reveal-stagger]');
    if (parent) {
      var siblings = Array.from(parent.querySelectorAll('[data-reveal]'));
      var idx = siblings.indexOf(el);
      if (idx >= 0) return idx * 75;
    }
    if (typeof index === 'number') return index * 75;
    return 0;
  }

  function revealElement(el, delay) {
    if (delay) el.style.transitionDelay = delay + 'ms';
    el.classList.add('is-visible', 'revealed');
  }

  function migrateLegacyReveals() {
    document.querySelectorAll('.reveal, .reveal-up, .reveal-left, .reveal-right, .reveal-scale').forEach(function (el) {
      if (el.hasAttribute('data-reveal')) return;
      var dir = 'up';
      if (el.classList.contains('reveal-left')) dir = 'left';
      else if (el.classList.contains('reveal-right')) dir = 'right';
      else if (el.classList.contains('reveal-scale')) dir = 'scale';
      else if (el.classList.contains('reveal')) dir = 'fade';
      el.setAttribute('data-reveal', dir);
    });
  }

  function staggerContainers() {
    document.querySelectorAll('.stagger').forEach(function (container) {
      container.setAttribute('data-reveal-stagger', '');
      Array.from(container.children).forEach(function (el, i) {
        if (!el.hasAttribute('data-reveal')) el.setAttribute('data-reveal', 'up');
        // 40ms steps, capped: at 80ms a ten-card grid finished revealing 1.3s
        // after it scrolled into view and read as a page still loading.
        el.setAttribute('data-reveal-delay', String(Math.min(i * 40, 240)));
      });
    });
  }

  function initReveal() {
    var nodes = document.querySelectorAll('[data-reveal]');
    if (!nodes.length) return;

    if (prefersReduced()) {
      nodes.forEach(function (el) { el.classList.add('is-visible', 'revealed'); });
      return;
    }

    nodes.forEach(function (el, i) {
      var rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) {
        revealElement(el, getDelay(el, i));
      }
    });

    if (!('IntersectionObserver' in window)) {
      nodes.forEach(function (el, i) {
        if (!el.classList.contains('is-visible')) revealElement(el, getDelay(el, i));
      });
      return;
    }

    observer = new IntersectionObserver(function (entries, obs) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        revealElement(el, getDelay(el));
        obs.unobserve(el);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -2% 0px' });

    nodes.forEach(function (el) {
      if (!el.classList.contains('is-visible')) observer.observe(el);
    });
  }

  function initCountUp() {
    document.querySelectorAll('[data-count-up]').forEach(function (el) {
      var target = parseInt(el.getAttribute('data-count-up'), 10);
      if (isNaN(target)) return;

      if (prefersReduced()) {
        el.textContent = String(target);
        return;
      }

      function run() {
        var start = 0;
        var duration = 800;
        var startTime = null;
        function step(ts) {
          if (!startTime) startTime = ts;
          var p = Math.min((ts - startTime) / duration, 1);
          var eased = 1 - Math.pow(1 - p, 3);
          el.textContent = String(Math.round(start + (target - start) * eased));
          if (p < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      }

      if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries, obs) {
          if (entries[0].isIntersecting) {
            run();
            obs.disconnect();
          }
        }, { threshold: 0.5 });
        io.observe(el);
      } else {
        run();
      }
    });
  }

  /* In-page anchors are the browser's job, and were taken off it here.
   *
   * This used to intercept every `a[href^="#"]`, preventDefault it, and
   * scroll by hand. Three things followed, all of them worse than doing
   * nothing:
   *
   *   - preventDefault stops the URL updating. A learner could not copy the
   *     address of a section, a shared #anchor link was not what the page
   *     showed, and Back did not step through the sections they had jumped to.
   *   - the offset was `.site-header` offsetHeight + 12, which does not
   *     include the attribution banner. With the banner up the real occluded
   *     height is 118px and this used 76, so a heading landed 42px too high,
   *     under the bar -- and the contents column marked the PREVIOUS section
   *     as current, because the heading never reached the reading line.
   *   - smooth/auto was decided in JS from prefers-reduced-motion, a second
   *     copy of a decision the stylesheet already makes.
   *
   * All three are already handled natively: `html { scroll-behavior: smooth }`
   * with `scroll-behavior: auto !important` under reduced motion, and
   * `scroll-padding-top: calc(var(--header-height) + 12px)` -- where
   * --header-height DOES include the banner. Native navigation is smooth,
   * correctly offset, reduced-motion aware, and keeps the URL and history. */

  /* Auto-tag common blocks so scroll reveals work sitewide without per-page markup */
  function autoEnhanceReveals() {
    var pairs = [
      ['.units-grid', '.unit-card', 'up'],
      ['.home-practice__grid', '.home-practice__copy, .hero-live', 'up'],
      ['.home-people', '.home-section__head, .home-person', 'up'],
      ['.home-endcta', '.home-endcta__inner', 'up'],
      ['.path-journey__intro', null, 'up'],
      /* '.page-unit .lesson-content' pair removed — lesson reading
         content must not animate (students scroll it to read). */
      ['.page-curriculum .section-head', null, 'up']
    ];

    pairs.forEach(function (pair) {
      var rootSel = pair[0];
      var childSel = pair[1];
      var dir = pair[2];
      document.querySelectorAll(rootSel).forEach(function (root) {
        if (childSel) {
          root.setAttribute('data-reveal-stagger', '');
          Array.from(root.querySelectorAll(childSel)).forEach(function (el, i) {
            if (el.hasAttribute('data-reveal')) return;
            el.setAttribute('data-reveal', dir);
            if (!el.hasAttribute('data-reveal-delay')) {
              el.setAttribute('data-reveal-delay', String(Math.min(i * 70, 420)));
            }
          });
        } else if (!root.hasAttribute('data-reveal')) {
          root.setAttribute('data-reveal', dir);
        }
      });
    });
  }

  /* Header logo — gentle 3D tilt on pointer, one spin on click */
  function initLogoMotion() {
    var brand = document.querySelector('.site-header .brand');
    if (!brand) return;
    var logo = brand.querySelector('.logo');
    if (!logo) return;

    brand.classList.add('brand--motion');
    logo.classList.add('logo--3d');

    if (prefersReduced()) return;

    var spinning = false;

    brand.addEventListener('pointermove', function (e) {
      if (spinning) return;
      var rect = brand.getBoundingClientRect();
      var px = (e.clientX - rect.left) / Math.max(rect.width, 1);
      var py = (e.clientY - rect.top) / Math.max(rect.height, 1);
      var rotY = (px - 0.5) * 28;
      var rotX = (0.5 - py) * 18;
      logo.style.transform =
        'perspective(420px) rotateX(' + rotX.toFixed(2) + 'deg) rotateY(' + rotY.toFixed(2) + 'deg) translateZ(6px)';
    });

    brand.addEventListener('pointerleave', function () {
      if (spinning) return;
      logo.style.transform = '';
    });

    brand.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      if (spinning) {
        e.preventDefault();
        return;
      }
      // On home, play the spin instead of reloading "/"
      if (document.body.classList.contains('page-home')) {
        e.preventDefault();
        // core.js's capture-phase click handler has already shown the
        // page-transition film + nav progress expecting a navigation
        // that now won't happen — clear them or they stay stuck.
        var pt = document.getElementById('page-transition');
        if (pt) pt.classList.remove('is-active');
        var np = document.getElementById('nav-progress');
        if (np) np.classList.remove('is-visible', 'is-active');
        try { sessionStorage.removeItem('pypath-nav'); } catch (err) {}
      }
      spinning = true;
      logo.classList.add('is-spinning');
      logo.style.transform = '';
      window.setTimeout(function () {
        logo.classList.remove('is-spinning');
        spinning = false;
      }, 900);
    });
  }

  /* Home atmosphere — soft scroll parallax on topo + trail stub */
  function initHomeParallax() {
    if (prefersReduced()) return;
    if (!document.body.classList.contains('page-home')) return;

    var topo = document.querySelector('.home-hero__topo');
    var trail = document.querySelector('.home-hero__trail-start');
    if (!topo && !trail) return;

    var ticking = false;
    function update() {
      ticking = false;
      var y = window.scrollY || document.scrollingElement.scrollTop || 0;
      if (topo) topo.style.transform = 'translate3d(0,' + (y * 0.12).toFixed(1) + 'px,0)';
      if (trail) trail.style.transform = 'translate3d(0,' + (y * -0.06).toFixed(1) + 'px,0)';
    }

    window.addEventListener(
      'scroll',
      function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(update);
      },
      { passive: true }
    );
    document.body.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }, { passive: true });
    update();
  }

  /* Path section — fade intro + gentle map lift as it enters */
  function initPathPresence() {
    if (prefersReduced()) return;
    var journey = document.querySelector('[data-path-journey]');
    if (!journey) return;
    var map = journey.querySelector('.path-journey__map');
    var intro = journey.querySelector('.path-journey__intro');
    if (intro && !intro.hasAttribute('data-reveal')) intro.setAttribute('data-reveal', 'up');
    if (map) map.classList.add('path-map--alive');
  }

  /* First-visit terminal boot intro + entrance choreography trigger.
     The inline gate script in index.html sets pp-wait/pp-boot before
     first paint; this builds and plays the overlay (pp-boot) or starts
     the choreography immediately (pp-wait only). Pages without those
     classes (every non-home page, reduced motion, JS-off) are untouched. */
  function initBootIntro() {
    var root = document.documentElement;

    function go() {
      if (!root.classList.contains('pp-go')) root.classList.add('pp-go');
    }

    if (!root.classList.contains('pp-boot')) {
      /* Already cleared -- by the inline gate's own cap or by the visitor
         touching something before this script arrived. That is now the common
         case rather than the exception, and it is the point: the gate that
         paints the cover is the one that removes it, so this file is a
         refinement of the animation rather than the only way out of it. */
      if (root.classList.contains('pp-wait')) requestAnimationFrame(go);
      return;
    }

    var overlay = document.createElement('div');
    overlay.className = 'pp-boot-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    var term = document.createElement('pre');
    term.className = 'pp-boot-term';
    var line1 = document.createElement('span');
    line1.innerHTML = '<span class="pp-boot-prompt">$ </span><span class="pp-boot-cmd"></span>';
    var caret = document.createElement('span');
    caret.className = 'pp-boot-caret';
    var lineBanner = document.createElement('span');
    var line2 = document.createElement('span');
    var lineCompile = document.createElement('span');
    var line3 = document.createElement('span');
    term.appendChild(line1);
    term.appendChild(caret);
    term.appendChild(lineBanner);
    term.appendChild(line2);
    term.appendChild(lineCompile);
    term.appendChild(line3);
    overlay.appendChild(term);
    document.body.appendChild(overlay);

    var CMD = 'python3 pypath.py';
    var cmdEl = line1.querySelector('.pp-boot-cmd');
    var timers = [];
    var finished = false;

    function later(fn, ms) { timers.push(window.setTimeout(fn, ms)); }

    function exit(fast) {
      if (finished) return;
      finished = true;
      timers.forEach(window.clearTimeout);
      window.removeEventListener('pointerdown', skip, true);
      window.removeEventListener('keydown', skip, true);
      window.removeEventListener('wheel', skip, true);
      window.removeEventListener('touchstart', skip, true);
      /* Drop the pre-paint cover first (hidden behind the opaque
         overlay, so the swap is invisible), then wipe the overlay
         up and start the choreography underneath. */
      root.classList.remove('pp-boot');
      go();
      overlay.classList.add('pp-boot-exit');
      window.setTimeout(function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }, fast ? 200 : 320);
    }

    function skip() { exit(true); }

    window.addEventListener('pointerdown', skip, true);
    window.addEventListener('keydown', skip, true);
    window.addEventListener('wheel', skip, { capture: true, passive: true });
    window.addEventListener('touchstart', skip, { capture: true, passive: true });

    /* Type the command (input is typed; output just prints — like a real
       terminal). The choreography below runs ~2.9s if left alone, and it is
       NOT left alone: index.html's gate caps the whole thing at 1500ms and
       clears it on any input. What plays is therefore as much of this as fits,
       which is the command, the banner and most of the progress bar.

       Deliberately not re-timed to fit exactly. A visitor who has already
       moved on should not be waiting for a tidier ending, and one who has not
       gets a terminal that was clearly mid-thought when the page arrived --
       which is what a real one looks like. */
    var i = 0;
    function typeChar() {
      if (finished) return;
      cmdEl.textContent = CMD.slice(0, i + 1);
      i++;
      if (i < CMD.length) later(typeChar, 30);
      else later(banner, 140);
    }

    function banner() {
      if (finished) return;
      lineBanner.textContent = '\nPyPath 1.0 (trailhead) — ten stops, one destination';
      later(progress, 260);
    }

    var step = 0;
    function progress() {
      if (finished) return;
      step++;
      line2.textContent = '\nLoading units [' + '#'.repeat(step) + '.'.repeat(10 - step) + '] ' + step + '/10';
      if (step < 10) later(progress, 55);
      else later(compile, 180);
    }

    function compile() {
      if (finished) return;
      lineCompile.innerHTML = '\nDrawing trail map ... <span class="pp-boot-ok">✓</span>';
      later(function () {
        line3.innerHTML = '\n<span class="pp-boot-ok">✓ ready — welcome to the trail</span>';
        later(function () { exit(false); }, 380);
      }, 240);
    }

    later(typeChar, 140);
  }

  document.addEventListener('DOMContentLoaded', function () {
    initBootIntro();
    migrateLegacyReveals();
    staggerContainers();
    autoEnhanceReveals();
    initPathPresence();
    initReveal();
    initCountUp();
    initLogoMotion();
    initHomeParallax();
  });
})();
