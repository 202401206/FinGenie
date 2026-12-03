import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Sidebar from "./Sidebar.jsx";
import { Modal } from "./Modal.jsx";
import "./AppLayout.css";

const PAGE_TITLES = {
  home: "Documents",
  upload: "Documents",
  transactions: "Transactions",
  dashboard: "Dashboard",
  summary: "AI Summary",
  settings: "Settings",
};

const MOBILE_NAV = "(width < 48rem)";

export function AppLayout({
  activePage,
  onNavigate,
  user,
  onLogout,
  children,
}) {
  const isAssistant = activePage === "assistant";
  const pageTitle = PAGE_TITLES[activePage] ?? PAGE_TITLES.home;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const layoutRef = useRef(null);
  const contentRef = useRef(null);
  const focusContent = useRef(false);
  const sidebarProps = { activePage, user, onLogout };

  useEffect(() => {
    const mobile = window.matchMedia(MOBILE_NAV);
    function closeAtDesktop(event) {
      if (!event.matches) setMobileNavOpen(false);
    }
    mobile.addEventListener("change", closeAtDesktop);
    return () => mobile.removeEventListener("change", closeAtDesktop);
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    if (focusContent.current) {
      contentRef.current.focus({ preventScroll: true });
      focusContent.current = false;
    }
  }, [activePage]);

  useLayoutEffect(() => {
    if (!isAssistant || !window.visualViewport) return;
    const viewport = window.visualViewport;
    const layout = layoutRef.current;

    function resize() {
      if (viewport.scale === 1) {
        layout.style.setProperty(
          "--assistant-viewport-height",
          `${viewport.height}px`,
        );
        layout.style.setProperty(
          "--assistant-viewport-offset",
          `${viewport.offsetTop}px`,
        );
      } else {
        layout.style.removeProperty("--assistant-viewport-height");
        layout.style.removeProperty("--assistant-viewport-offset");
      }
    }

    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      layout.style.removeProperty("--assistant-viewport-height");
      layout.style.removeProperty("--assistant-viewport-offset");
    };
  }, [isAssistant]);

  function navigateFromDrawer(page) {
    focusContent.current = page !== activePage;
    setMobileNavOpen(false);
    onNavigate(page);
  }

  const menuButton = (
    <button
      type="button"
      className="fg-mobile-menu"
      aria-label="Open navigation"
      aria-haspopup="dialog"
      aria-expanded={mobileNavOpen}
      aria-controls={mobileNavOpen ? "fg-mobile-navigation" : undefined}
      onClick={() => setMobileNavOpen(true)}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </button>
  );

  return (
    <div
      ref={layoutRef}
      className={
        isAssistant ? "fg-app-layout fg-app-layout--assistant" : "fg-app-layout"
      }
    >
      <Sidebar {...sidebarProps} onNavigate={onNavigate} />

      <div className="fg-main-area">
        {isAssistant ? (
          menuButton
        ) : (
          <header className="fg-topbar">
            <div className="fg-topbar-inner">
              {menuButton}
              <p className="fg-topbar-page-info">{pageTitle}</p>
            </div>
          </header>
        )}

        <main ref={contentRef} tabIndex={-1} className="fg-page-content">
          {children}
        </main>
      </div>

      {mobileNavOpen && (
        <Modal
          id="fg-mobile-navigation"
          className="fg-navigation-drawer"
          label="FinGenie navigation"
          onDismiss={() => setMobileNavOpen(false)}
        >
          <Sidebar
            {...sidebarProps}
            onNavigate={navigateFromDrawer}
            onDismiss={() => setMobileNavOpen(false)}
            onLogout={
              onLogout &&
              (() => {
                setMobileNavOpen(false);
                onLogout();
              })
            }
          />
        </Modal>
      )}
    </div>
  );
}

export default AppLayout;
