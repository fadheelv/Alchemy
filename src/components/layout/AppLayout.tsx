import { Outlet } from "react-router-dom";
import { AppHeader } from "./AppHeader";
import { AppSidebar } from "./AppSidebar";
import { useEffect } from "react";
import { startSimulator } from "@/lib/simulator";
import { useAuth } from "@/contexts/AuthContext";
import { DemoNav } from "@/demo/demo-nav";

export const AppLayout = () => {
  const { user } = useAuth();
  useEffect(() => {
    if (user) startSimulator(5000);
  }, [user]);

  return (
    <div className="min-h-screen flex w-full bg-background">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <AppHeader />
        <DemoNav />
        <main className="flex-1 p-4 md:p-6 lg:p-8 animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
