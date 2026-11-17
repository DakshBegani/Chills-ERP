"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  ArrowLeft,
  Boxes,
  ClipboardList,
  CreditCard,
  FileText,
  Gauge,
  PackageSearch,
  ReceiptText,
  RotateCcw,
  Settings,
  TrendingUp,
  LogOut,
  Menu,
  X,
  Truck,
  Users
} from "lucide-react";
import { RoleCode, roleLabels, visibleNavForRole } from "@/lib/access-control";
import { useActiveRole } from "@/components/AppProviders";
import { AddPartyButton } from "@/components/AddPartyButton";
import { ChangePasswordGate } from "@/components/ChangePasswordGate";
import { ConfirmationProvider, successMessages, useConfirm } from "@/components/Confirmation";
import { useErpStore } from "@/components/ErpStoreProvider";
import { copy } from "@/lib/content";
import { navItems } from "@/lib/routes";
import { useLabels } from "@/lib/use-labels";

const navIcons = {
  dashboard: Gauge,
  parties: Users,
  products: PackageSearch,
  priceLists: ReceiptText,
  orders: ClipboardList,
  dispatch: Truck,
  invoices: FileText,
  payments: CreditCard,
  returns: RotateCcw,
  stock: Boxes,
  reports: BarChart3,
  analytics: TrendingUp,
  settings: Settings
};

function pageTitleForPath(pathname: string, fallback: string) {
  if (pathname === "/counter") return "Enter Counter";
  if (pathname === "/counter/outcome") return "Counter";
  if (pathname === "/orders/new/items" || pathname === "/items") return "Choose Items";
  if (pathname.startsWith("/items/")) return "Choose Products";
  if (pathname === "/orders/new") return "Create Order";
  if (pathname.startsWith("/orders/")) return "Order Details";
  if (pathname.startsWith("/order-details/")) return "Order Details";
  if (pathname.startsWith("/dispatch/")) return "Dispatch Details";
  if (pathname.startsWith("/invoices/") && pathname.endsWith("/edit")) return "Edit Invoice";
  if (pathname.startsWith("/invoices/")) return "Invoice";
  if (pathname.startsWith("/parties/")) return "Party Details";
  if (pathname.startsWith("/delivery/stock/edit")) return "Edit Stock";
  if (pathname === "/delivery/stock") return "Stock";
  if (pathname === "/delivery/invoice/new") return "Create Invoice";
  if (pathname.startsWith("/delivery/item-picker")) return "Choose Items";
  if (pathname === "/delivery/report") return "Daily Delivery Report";
  if (pathname.startsWith("/delivery/")) return "Delivery Details";
  return fallback;
}

function canOpenPath(pathname: string, visibleNav: ReturnType<typeof visibleNavForRole>, role: RoleCode) {
  if (pathname === "/") return true;
  if (pathname.startsWith("/access")) return visibleNav.access;
  if (pathname.startsWith("/counter")) return visibleNav.orders;
  if (pathname.startsWith("/orders")) return visibleNav.orders;
  if (pathname.startsWith("/order-details")) return visibleNav.orders;
  if (pathname.startsWith("/items")) return visibleNav.orders;
  if (pathname.startsWith("/dispatch")) return visibleNav.dispatch;
  if (pathname.startsWith("/delivery/stock")) return visibleNav.stock;
  if (pathname.startsWith("/delivery/invoice")) return visibleNav.invoices;
  if (pathname.startsWith("/delivery")) return visibleNav.orders;
  if (pathname.startsWith("/invoices")) return visibleNav.invoices;
  if (pathname.startsWith("/payments")) return visibleNav.payments || visibleNav.invoices;
  if (pathname.startsWith("/settings")) return visibleNav.settings;
  if (pathname.startsWith("/parties")) return visibleNav.parties;
  if (pathname.startsWith("/products")) return visibleNav.products;
  if (pathname.startsWith("/price-lists")) return visibleNav.priceLists;
  if (pathname.startsWith("/returns")) return visibleNav.returns;
  if (pathname.startsWith("/stock")) return visibleNav.stock;
  if (pathname.startsWith("/daily-report")) return visibleNav.reports;
  if (pathname.startsWith("/analytics")) return visibleNav.analytics;
  if (pathname.startsWith("/reports")) return visibleNav.reports;
  return true;
}

/** Shows the confirmation for links that arrive with ?success=<key>, then removes the parameter. */
function SuccessParamWatcher({ pathname }: { pathname: string }) {
  const confirm = useConfirm();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const message = successMessages[params.get("success") ?? ""];
    if (!message) return;
    confirm(message);
    params.delete("success");
    const cleanUrl = `${window.location.pathname}${params.size ? `?${params.toString()}` : ""}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", cleanUrl);
  }, [confirm, pathname]);
  return null;
}

function LoadErrorBanner() {
  const { loadError, refresh } = useErpStore();
  if (!loadError) return null;
  return (
    <div className="load-error-banner" role="alert">
      <span>Could not load the latest data. Check the internet connection.</span>
      <button type="button" className="button secondary" onClick={() => void refresh()}>Retry</button>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ConfirmationProvider>
      <AppShellFrame>{children}</AppShellFrame>
    </ConfirmationProvider>
  );
}

function AppShellFrame({ children }: { children: React.ReactNode }) {
  const { role, session, isAuthLoaded, logout } = useActiveRole();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === "/login";

  const labels = useLabels();
  const visibleNav = useMemo(() => visibleNavForRole(role), [role]);
  const canOpenCurrentPage = canOpenPath(pathname, visibleNav, role);
  const visibleItems = navItems
    .filter((item) => visibleNav[item.key])
    .map((item) => {
      if (role === "DELIVERY" && item.key === "stock") return { ...item, href: "/delivery/stock" };
      if ((role === "MARKETING" || role === "DELIVERY") && item.key === "reports") {
        return { ...item, href: "/daily-report", label: "My Daily Report" };
      }
      if (role === "BACK_OFFICE" && item.key === "reports") {
        return { ...item, href: "/daily-report", label: "Daily Stock Report" };
      }
      if (item.key === "dashboard") return { ...item, label: "Home" };
      if (item.key === "settings") return { ...item, label: labels.settingsTitle };
      return item;
    });
  const activeNavKey = pathname.startsWith("/counter")
    ? "orders"
    : pathname.startsWith("/delivery/stock")
    ? "stock"
    : pathname.startsWith("/delivery/invoice")
      ? "invoices"
      : pathname.startsWith("/delivery")
        ? "orders"
        : pathname.startsWith("/order-details")
          ? "orders"
          : pathname.startsWith("/items")
            ? "orders"
          : pathname.startsWith("/daily-report")
            ? "reports"
        : null;
  const activeItem = visibleItems.find((item) => item.href === pathname || item.key === activeNavKey) ?? visibleItems[0];
  const isDashboard = pathname === "/";
  const pageTitle = pageTitleForPath(pathname, activeItem?.label ?? copy.app.name);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname, role]);

  useEffect(() => {
    if (!isAuthLoaded) return;
    if (!session && !isLoginPage) {
      router.replace("/login");
      return;
    }
    if (session && isLoginPage) {
      router.replace("/");
    }
  }, [isAuthLoaded, isLoginPage, router, session]);

  async function signOut() {
    await logout();
    router.replace("/login");
  }

  if (!isAuthLoaded) {
    return <div className="auth-loading">{copy.common.loading}</div>;
  }

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (!session) {
    return <div className="auth-loading">{copy.common.loading}</div>;
  }

  if (session.mustChangePassword) {
    return <ChangePasswordGate />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-logo-shell">
            <img src="/brand/chills-logo.png" alt="Chills Amore logo" />
          </span>
          <div>
            <strong>{copy.app.name}</strong>
            <small>{copy.app.tagline}</small>
          </div>
        </Link>
        <div className="role-card">
          <label>{copy.auth.title}</label>
          <strong>{session.displayName}</strong>
          <small>{roleLabels[role]}</small>
          <button type="button" className="sidebar-logout" onClick={signOut}>Logout</button>
        </div>
        <nav>
          {visibleItems.map((item) => {
            const Icon = navIcons[item.key];
            const isActive = item.href === pathname || item.key === activeNavKey;

            return (
            <Link key={item.href} href={item.href as Route} className={isActive ? "active" : undefined}>
              <Icon size={18} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
            );
          })}
        </nav>
      </aside>
      <main className="main-shell">
        <div className="top-command-bar">
          {isDashboard ? (
            <button className="mobile-menu-button" onClick={() => setIsMobileMenuOpen(true)} aria-label={copy.nav.openMenu}>
              <Menu size={20} aria-hidden="true" />
            </button>
          ) : (
            <button className="mobile-menu-button" onClick={() => router.back()} aria-label="Go back">
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          )}
          <div className="top-command-title">
            <strong>{pageTitle}</strong>
          </div>
          <img className="top-brand-mark" src="/brand/chills-logo.png" alt="" aria-hidden="true" />
        </div>
        <SuccessParamWatcher pathname={pathname} />
        <LoadErrorBanner />
        {/*
          Keyed on the path so React remounts it per navigation — that is what
          re-runs the entry animation. Without the key the element persists and
          each new screen would appear with no transition at all.
        */}
        <div className="route-view" key={pathname}>
          {canOpenCurrentPage ? children : (
            <div className="panel empty-state">
              <p className="eyebrow">{copy.auth.title}</p>
              <h1>Access restricted</h1>
              <p>This profile cannot open this workflow. Sign in as Admin if you need full ERP access.</p>
            </div>
          )}
        </div>
      </main>
      {isMobileMenuOpen ? (
        <div className="mobile-menu-backdrop" role="dialog" aria-modal="true">
          <aside className="mobile-menu-panel">
            <header>
              <Link href="/" className="brand">
                <span className="brand-logo-shell">
                  <img src="/brand/chills-logo.png" alt="Chills Amore logo" />
                </span>
                <div>
                  <strong>{copy.app.name}</strong>
                  <small>{copy.app.tagline}</small>
                </div>
              </Link>
              <button className="icon-button" onClick={() => setIsMobileMenuOpen(false)} aria-label={copy.nav.closeMenu}>
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <div className="role-card mobile-role-card">
              <label>{copy.auth.title}</label>
              <strong>{session.displayName}</strong>
              <small>{roleLabels[role]}</small>
            </div>
            {visibleNav.parties ? <AddPartyButton variant="primary" /> : null}
            <nav className="mobile-menu-list">
              {visibleItems.map((item) => {
                const Icon = navIcons[item.key];
                const isActive = item.href === pathname || item.key === activeNavKey;

                return (
                  <Link key={item.href} href={item.href as Route} className={`mobile-menu-row ${isActive ? "active" : ""}`}>
                    <Icon size={19} aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <button type="button" className="button menu-logout" onClick={signOut}>
              <LogOut size={18} aria-hidden="true" /> Log out
            </button>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
