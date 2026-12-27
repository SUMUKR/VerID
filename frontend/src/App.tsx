import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { Navbar } from "./components/Navbar";
import { LoadingState } from "./components/StateViews";
import { LandingPage } from "./pages/LandingPage";
import { AuthPage } from "./pages/AuthPage";
import { UserDashboardPage } from "./pages/UserDashboardPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";
import { AdminReviewPage } from "./pages/AdminReviewPage";
import { UploadWizardPage } from "./pages/UploadWizardPage";
import { DocumentDetailPage } from "./pages/DocumentDetailPage";
import { ProceedPage } from "./pages/ProceedPage";
import { PublicSharePage } from "./pages/PublicSharePage";
import { DemoLockerPage } from "./pages/DemoLockerPage";

function AuthRequiredRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState label="Checking session..." />;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

function RoleRoute({
  allowedRole,
  children,
}: {
  allowedRole: "user" | "admin";
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState label="Checking session..." />;
  if (!user) return <Navigate to="/auth" replace />;
  if (user.role !== allowedRole) {
    return (
      <Navigate
        to={user.role === "admin" ? "/admin" : "/dashboard"}
        replace
      />
    );
  }
  return <>{children}</>;
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col">
            <Navbar />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route
                  path="/dashboard"
                  element={
                    <RoleRoute allowedRole="user">
                      <UserDashboardPage />
                    </RoleRoute>
                  }
                />
                <Route
                  path="/upload"
                  element={
                    <RoleRoute allowedRole="user">
                      <UploadWizardPage />
                    </RoleRoute>
                  }
                />
                <Route
                  path="/documents/:id"
                  element={
                    <RoleRoute allowedRole="user">
                      <DocumentDetailPage />
                    </RoleRoute>
                  }
                />
                <Route
                  path="/documents/:id/proceed"
                  element={
                    <RoleRoute allowedRole="user">
                      <ProceedPage />
                    </RoleRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <RoleRoute allowedRole="admin">
                      <AdminDashboardPage />
                    </RoleRoute>
                  }
                />
                <Route
                  path="/admin/review/:id"
                  element={
                    <RoleRoute allowedRole="admin">
                      <AdminReviewPage />
                    </RoleRoute>
                  }
                />
                <Route path="/share/:token" element={<PublicSharePage />} />
                <Route
                  path="/locker"
                  element={
                    <AuthRequiredRoute>
                      <DemoLockerPage />
                    </AuthRequiredRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
