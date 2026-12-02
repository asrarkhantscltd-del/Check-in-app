import { Switch, Route, Redirect, useLocation } from "wouter";
import { useEffect } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { useAccountState } from "@/hooks/use-account-state";
import { ThemeProvider } from "@/lib/theme-context";
import { BottomNav } from "@/components/bottom-nav";
import MaintenancePage from "@/pages/maintenance";
import NotFound from "@/pages/not-found";
import CheckInPage from "@/pages/check-in";
import FeedPage from "@/pages/feed";
import HelplinesPage from "@/pages/helplines";
import SettingsPage from "@/pages/settings";
import LoginPage from "@/pages/login";
import RegisterPage from "@/pages/register";
import OnboardingPage from "@/pages/onboarding";
import InvitePage from "@/pages/invite";
import HomePage from "@/pages/home";
import CommunitiesPage from "@/pages/communities";
import PrivacySettingsPage from "@/pages/privacy-settings";
import AdminPage from "@/pages/admin";
import VerifyPage from "@/pages/verify";
import ForgotPasswordPage from "@/pages/forgot-password";
import ResetPasswordPage from "@/pages/reset-password";
import ConnectionsPage from "@/pages/connections";
import HelpPage from "@/pages/help";
import EditProfilePage from "@/pages/edit-profile";
import WelcomeInvitePage from "@/pages/welcome-invite";
import JoinFamilyPage from "@/pages/join-family";
import ClaimManagerPage from "@/pages/claim-manager";
import OrgDashboardPage from "@/pages/org-dashboard";
import LandingPage from "@/pages/landing";
import CommunityDetailPage from "@/pages/community-detail";
import RoleSelectionPage from "@/pages/role-selection";
import ChoosePlanPage from "@/pages/choose-plan";
import PrivacyPage from "@/pages/privacy";
import { PageSkeleton } from "@/components/loading-skeleton";
import { hideSplashAfterPaint } from "@/lib/capacitor";
import { Toaster } from "@/components/ui/toaster";

function ProtectedRoute({ 
  component: Component, 
  requireVerified = true,
  requireSubscription = true,
  allowLimited = false
}: { 
  component: () => JSX.Element | null; 
  requireVerified?: boolean;
  requireSubscription?: boolean;
  allowLimited?: boolean;
}) {
  const [location] = useLocation();
  const { isAuthenticated, isLoading, user } = useAuth();
  const { state: accountState, isResolved: accountResolved } = useAccountState();

  if (isLoading) {
    return <PageSkeleton />;
  }

  if (!isAuthenticated) {
    return <Redirect to="/login" />;
  }

  // A user who signed in with a temporary password must set a new one before
  // anything else. Enforced here in the router so it can't be swallowed by a
  // competing redirect. Excludes the reset page itself to avoid a loop.
  if (user?.requiresPasswordReset && location !== "/reset-password") {
    return <Redirect to="/reset-password" />;
  }

  // Redirect unverified users to verification page (except admin)
  if (requireVerified && !user?.mobileVerified && user?.role !== 'ADMIN') {
    return <Redirect to="/verify" />;
  }

  // Whether this route's access depends on the subscription state.
  // Admins and org managers are never gated on a subscription.
  const subscriptionGated =
    requireSubscription && !allowLimited && user?.role !== 'ADMIN' && user?.role !== 'ORG_MANAGER';

  // Wait until we actually know the account state before deciding. Treating an
  // unresolved (still-loading) state as "no plan" is what wrongly bounced active
  // users to the Choose-a-plan screen until they refreshed.
  if (subscriptionGated && !accountResolved) {
    return <PageSkeleton />;
  }

  // Redirect users without an active subscription to plan selection.
  // LIMITED = no subscription, INACTIVE = subscription expired/cancelled.
  if (subscriptionGated && (accountState === "LIMITED" || accountState === "INACTIVE")) {
    return <Redirect to="/choose-plan" />;
  }

  return <Component />;
}

function PublicRoute({ component: Component }: { component: () => JSX.Element }) {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return <PageSkeleton />;
  }

  if (isAuthenticated) {
    // A temporary-password login must set a new password before proceeding.
    if (user?.requiresPasswordReset) {
      return <Redirect to="/reset-password" />;
    }
    // Redirect based on role and verification status
    if (user?.role === 'ADMIN') {
      return <Redirect to="/admin" />;
    }
    if (user?.role === 'ORG_MANAGER') {
      return <Redirect to="/org-dashboard" />;
    }
    if (!user?.mobileVerified) {
      return <Redirect to="/verify" />;
    }
    // V1: Route to Check-In instead of Home
    return <Redirect to="/check-in" />;
  }

  return <Component />;
}

// Reset scroll to the top whenever the route changes, so a new page never
// opens part-way down (carrying over the previous page's scroll position).
function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    // #root is the single scroll container (see index.css), so reset it.
    const root = document.getElementById("root");
    if (root) root.scrollTo({ top: 0, left: 0, behavior: "auto" });
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

function AppLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, activeRole } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const isVerified = user?.mobileVerified ?? false;
  // Show nav for regular users and managers viewing as member
  const isViewingAsManager = activeRole === 'MANAGER';
  const showNav = isAuthenticated && !isAdmin && !isViewingAsManager && isVerified;

  return (
    <div className="min-h-screen bg-background">
      <ScrollToTop />
      {children}
      {showNav && <BottomNav />}
    </div>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/">
        <PublicRoute component={LandingPage} />
      </Route>
      <Route path="/home">
        {/* V1: Home removed, redirect to Check-In */}
        <Redirect to="/check-in" />
      </Route>
      <Route path="/check-in">
        <ProtectedRoute component={CheckInPage} />
      </Route>
      <Route path="/feed">
        <ProtectedRoute component={FeedPage} />
      </Route>
      <Route path="/communities">
        <ProtectedRoute component={CommunitiesPage} />
      </Route>
      <Route path="/communities/:id">
        <ProtectedRoute component={CommunityDetailPage} />
      </Route>
      <Route path="/helplines">
        <ProtectedRoute component={HelplinesPage} />
      </Route>
      <Route path="/settings">
        <ProtectedRoute component={SettingsPage} allowLimited={true} />
      </Route>
      <Route path="/privacy-settings">
        <ProtectedRoute component={PrivacySettingsPage} />
      </Route>
      <Route path="/invite">
        <ProtectedRoute component={InvitePage} />
      </Route>
      <Route path="/onboarding">
        <ProtectedRoute component={OnboardingPage} />
      </Route>
      <Route path="/login">
        <PublicRoute component={LoginPage} />
      </Route>
      <Route path="/register">
        <PublicRoute component={RegisterPage} />
      </Route>
      <Route path="/welcome-invite/:inviteId">
        <WelcomeInvitePage />
      </Route>
      {/* Family invite for someone who already has an account: they sign in and
          accept rather than registering, so this must work logged out and in. */}
      <Route path="/join-family/:inviteId">
        <JoinFamilyPage />
      </Route>
      {/* The manager-invite SMS has always linked here; the screen was never
          built, so every manager invite dead-ended on the 404 page. */}
      <Route path="/claim-manager/:token">
        <ClaimManagerPage />
      </Route>
      <Route path="/forgot-password">
        <ForgotPasswordPage />
      </Route>
      <Route path="/reset-password">
        <ProtectedRoute component={ResetPasswordPage} requireVerified={false} requireSubscription={false} />
      </Route>
      {/* Neither of these is a paid feature, and requiring a subscription on
          them created a loop: /verify sent an unsubscribed user to /choose-plan,
          which sent an unverified user straight back to /verify. */}
      <Route path="/role-selection">
        <ProtectedRoute component={RoleSelectionPage} requireVerified={false} requireSubscription={false} />
      </Route>
      <Route path="/verify">
        <ProtectedRoute component={VerifyPage} requireVerified={false} requireSubscription={false} />
      </Route>
      <Route path="/admin">
        <ProtectedRoute component={AdminPage} />
      </Route>
      <Route path="/org-dashboard">
        <ProtectedRoute component={OrgDashboardPage} />
      </Route>
      <Route path="/connections">
        <ProtectedRoute component={ConnectionsPage} />
      </Route>
      <Route path="/help">
        <ProtectedRoute component={HelpPage} />
      </Route>
      <Route path="/edit-profile">
        <ProtectedRoute component={EditProfilePage} />
      </Route>
      <Route path="/choose-plan">
        <ProtectedRoute component={ChoosePlanPage} requireSubscription={false} />
      </Route>
      <Route path="/privacy">
        <PrivacyPage />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const { data, isLoading, isError } = useQuery<{ maintenance: boolean }>({
    queryKey: ["/api/maintenance-status"],
    refetchInterval: 60000,
    retry: 1,
  });

  if (isLoading) {
    return <PageSkeleton />;
  }

  if (isError || data?.maintenance) {
    return <MaintenancePage />;
  }

  return <>{children}</>;
}

// Holds the native launch splash until the app knows who the user is, so it
// covers the loading state rather than fading out into it. Dropping the splash
// at first paint is what made the boot look like two splash screens: the logo
// storyboard, then the in-app loading screen.
function SplashGate({ children }: { children: React.ReactNode }) {
  const { isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading) hideSplashAfterPaint();
  }, [isLoading]);

  return <>{children}</>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MaintenanceGate>
          <AuthProvider>
            <SplashGate>
              <TooltipProvider>
                <AppLayout>
                  <Router />
                </AppLayout>
                {/* Nothing rendered this, so every toast in the app was
                    invisible: wrong password, failed invites, all of it. */}
                <Toaster />
              </TooltipProvider>
            </SplashGate>
          </AuthProvider>
        </MaintenanceGate>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
