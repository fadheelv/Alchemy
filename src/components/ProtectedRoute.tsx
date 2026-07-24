import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2 } from "lucide-react";
import { ReactNode } from "react";

interface Props {
  children?: ReactNode;
}

/**
 * ProtectedRoute
 * ─────────────
 * Support 2 cara pakai:
 *
 * 1. Dengan children — sesuai pola App.tsx kamu:
 *    <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
 *      <Route path="/" element={<Dashboard />} />
 *    </Route>
 *    → children (<AppLayout />) di-render, nested routes masuk via <Outlet />
 *      yang ada di dalam AppLayout.
 *
 * 2. Tanpa children — pakai Outlet langsung:
 *    <Route element={<ProtectedRoute />}>
 *      <Route path="/" element={<Dashboard />} />
 *    </Route>
 */
export const ProtectedRoute = ({ children }: Props) => {
  const { user, loading } = useAuth();

  // Masih cek session → spinner
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  // Belum login → redirect ke /auth
  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  // Sudah login:
  // - Kalau ada children (misal <AppLayout />) → render children
  //   (AppLayout sendiri harus punya <Outlet /> di dalamnya untuk nested routes)
  // - Kalau tidak ada children → render <Outlet /> langsung
  return children ? <>{children}</> : <Outlet />;
};

export default ProtectedRoute;