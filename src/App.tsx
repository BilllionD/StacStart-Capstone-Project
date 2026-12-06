import { useEffect, type ReactNode } from 'react';
import { HashRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { StoreProvider, useStore } from '@/state/store';
import { Toaster } from '@/ui/overlays';
import { EmptyState } from '@/ui/primitives';
import { Page } from '@/ui/page';
import { AppShell } from '@/layout/AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { AcceptInvitePage, ForgotPasswordPage, ResetPasswordPage } from '@/features/auth/RecoveryPages';
import { OnboardingPage } from '@/features/onboarding/OnboardingPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { ProductDetailPage } from '@/features/products/ProductDetailPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { OrderEditorPage } from '@/features/orders/OrderEditorPage';
import { OrderDetailPage } from '@/features/orders/OrderDetailPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { TeamPage } from '@/features/team/TeamPage';
import { SettingsPage } from '@/features/settings/SettingsPage';

function PublicOnly({ children }: { children: ReactNode }) {
  const { user } = useStore();
  return user ? <Navigate to="/" replace /> : <>{children}</>;
}

function RequireAuth({ onboarding }: { onboarding?: boolean }) {
  const { db, user, logout, toast } = useStore();
  const location = useLocation();
  const inactive = !!user && user.status !== 'active';
  useEffect(() => {
    if (inactive) {
      logout();
      toast({ kind: 'error', title: 'Your access has been deactivated', description: 'Contact the business owner.' });
    }
  }, [inactive, logout, toast]);
  if (!db || !user || inactive) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!onboarding && !db.onboarded && user.role === 'owner') return <Navigate to="/onboarding" replace />;
  if (onboarding && db.onboarded) return <Navigate to="/" replace />;
  return <Outlet />;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function NotFound() {
  return (
    <Page>
      <EmptyState title="Page not found" description="The page you're looking for doesn't exist." action={<Link to="/" className="text-sm font-medium text-primary-text">Go to dashboard</Link>} />
    </Page>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <HashRouter>
        <ScrollToTop />
        <Routes>
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          <Route path="/register" element={<PublicOnly><RegisterPage /></PublicOnly>} />
          <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/accept-invite" element={<PublicOnly><AcceptInvitePage /></PublicOnly>} />

          <Route element={<RequireAuth onboarding />}>
            <Route path="/onboarding" element={<OnboardingPage />} />
          </Route>

          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="products" element={<ProductsPage />} />
              <Route path="products/:id" element={<ProductDetailPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="orders/new" element={<OrderEditorPage />} />
              <Route path="orders/:id" element={<OrderDetailPage />} />
              <Route path="orders/:id/edit" element={<OrderEditorPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="team" element={<TeamPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
        <Toaster />
      </HashRouter>
    </StoreProvider>
  );
}
