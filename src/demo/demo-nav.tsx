import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { NAV_ITEMS } from "@/components/layout/AppSidebar";
import { IS_DEMO } from "./config";

/** The sidebar is hidden on phones, so the demo adds a row of links that scrolls sideways. */
export const DemoNav = () => {
  const { pathname } = useLocation();
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (active) nav.current?.scrollTo({ left: active.offsetLeft - 16, behavior: "smooth" });
  }, [pathname]);

  if (!IS_DEMO) return null;
  return (
    <nav
      ref={nav}
      aria-label="Pages"
      className="relative flex gap-1 overflow-x-auto border-b bg-card px-3 py-1.5 md:hidden"
    >
      {NAV_ITEMS.map(({ to, icon: Icon, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm ${
              isActive ? "bg-primary font-semibold text-primary-foreground" : "text-foreground"
            }`
          }
        >
          <Icon className="h-4 w-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
};
