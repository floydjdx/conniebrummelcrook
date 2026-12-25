/* Site interactions: sticky header state, Books mega menu, mobile navigation drawer. */
(() => {
  const header = document.getElementById('site-header');

  // Header shadow once the page scrolls.
  if (header) {
    const updateHeader = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
    updateHeader();
    window.addEventListener('scroll', updateHeader, { passive: true });
  }

  // -------------------------------------------------------------------------
  // Books mega menu
  // -------------------------------------------------------------------------
  const megaItem = document.querySelector('.primary-nav__item--mega');
  const megaTrigger = megaItem?.querySelector('[data-mega-trigger]');
  let megaPinned = false;

  const closeMega = (refocus = false) => {
    if (!megaItem || !megaTrigger) return;
    megaPinned = false;
    megaItem.classList.remove('is-open');
    megaTrigger.setAttribute('aria-expanded', 'false');
    if (refocus) megaTrigger.focus();
  };

  const openMega = () => {
    if (!megaItem || !megaTrigger) return;
    megaItem.classList.add('is-open');
    megaTrigger.setAttribute('aria-expanded', 'true');
  };

  if (megaItem && megaTrigger) {
    // Hover opens the menu; a click pins it open (click again to close).
    megaItem.addEventListener('mouseenter', () => {
      if (window.matchMedia('(min-width: 1081px)').matches) openMega();
    });

    megaItem.addEventListener('mouseleave', () => {
      if (megaItem.classList.contains('is-open')) closeMega();
    });

    megaTrigger.addEventListener('click', (event) => {
      event.preventDefault();
      if (megaPinned) {
        closeMega();
      } else {
        megaPinned = true;
        openMega();
      }
    });

    megaItem.addEventListener('focusout', (event) => {
      if (!megaItem.contains(event.relatedTarget) && megaItem.classList.contains('is-open')) closeMega();
    });

    document.addEventListener('click', (event) => {
      if (!megaItem.contains(event.target)) closeMega();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && megaItem.classList.contains('is-open')) {
        event.preventDefault();
        closeMega(true);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Mobile navigation drawer
  // -------------------------------------------------------------------------
  const mobileNav = document.getElementById('mobile-nav');
  const navOpeners = document.querySelectorAll('[data-nav-open]');
  const navClosers = mobileNav?.querySelectorAll('[data-nav-close]') || [];
  const navPanel = mobileNav?.querySelector('.mobile-nav__panel');
  let lastFocused = null;

  const openNav = (trigger) => {
    if (!mobileNav) return;
    lastFocused = trigger || document.activeElement;
    mobileNav.hidden = false;
    document.body.classList.add('nav-open');
    navOpeners.forEach((b) => b.setAttribute('aria-expanded', 'true'));
    const closeButton = mobileNav.querySelector('.mobile-nav__head [data-nav-close]');
    window.requestAnimationFrame(() => closeButton?.focus());
  };

  const closeNav = () => {
    if (!mobileNav || mobileNav.hidden) return;
    mobileNav.hidden = true;
    document.body.classList.remove('nav-open');
    navOpeners.forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    lastFocused = null;
  };

  navOpeners.forEach((button) => {
    button.addEventListener('click', () => {
      if (mobileNav?.hidden) openNav(button);
      else closeNav();
    });
  });

  navClosers.forEach((button) => button.addEventListener('click', closeNav));

  // Close the drawer after following an in-page anchor link.
  mobileNav?.querySelectorAll('a[href]').forEach((link) => {
    link.addEventListener('click', () => {
      // Allow the browser to navigate first.
      window.setTimeout(closeNav, 0);
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mobileNav && !mobileNav.hidden) {
      event.preventDefault();
      closeNav();
    }

    // Keep keyboard focus inside the open drawer.
    if (event.key === 'Tab' && mobileNav && !mobileNav.hidden && navPanel) {
      const focusables = Array.from(
        navPanel.querySelectorAll('a[href], button:not([disabled]), input, summary, [tabindex]:not([tabindex="-1"])')
      ).filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  const desktopQuery = window.matchMedia('(min-width: 1081px)');
  const handleViewportChange = (event) => {
    if (event.matches) closeNav();
  };
  if (typeof desktopQuery.addEventListener === 'function') desktopQuery.addEventListener('change', handleViewportChange);
  else if (typeof desktopQuery.addListener === 'function') desktopQuery.addListener(handleViewportChange);
})();
