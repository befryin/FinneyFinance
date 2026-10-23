import React, { lazy, Suspense, useEffect } from 'react';
import { Switch, Route, Router as WouterRouter, Redirect } from 'wouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ThemeProvider } from 'next-themes';
import { PrivacyProvider } from '@/contexts/PrivacyContext';
import { DensityProvider } from '@/contexts/DensityContext';
import Layout from '@/components/Layout';

// Lazy load route pages
const Login = lazy(() => import('@/pages/Login'));
const Admin = lazy(() => import('@/pages/Admin'));
const OverviewDashboard = lazy(() => import('@/pages/OverviewDashboard'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Portfolios = lazy(() => import('@/pages/Portfolios'));
const Holdings = lazy(() => import('@/pages/Holdings'));
const Transactions = lazy(() => import('@/pages/Transactions'));
const ImportPage = lazy(() => import('@/pages/Import'));
const ExportPage = lazy(() => import('@/pages/Export'));
const Distributions = lazy(() => import('@/pages/Distributions'));
const Reports = lazy(() => import('@/pages/Reports'));
const Contributions = lazy(() => import('@/pages/Contributions'));
const SettingsPage = lazy(() => import('@/pages/Settings'));
const SellCalculator = lazy(() => import('@/pages/SellCalculator'));
const TargetAllocation = lazy(() => import('@/pages/TargetAllocation'));
const NotFound = lazy(() => import('@/pages/not-found'));
const IframeViewer = lazy(() => import('@/pages/IframeViewer'));

// Expense Tracking Pages
const BankingAccounts = lazy(() => import('@/pages/BankingAccounts'));
const Ledger = lazy(() => import('@/pages/Ledger'));
const Categories = lazy(() => import('@/pages/Categories'));
const ExpenseImport = lazy(() => import('@/pages/ExpenseImport'));
const ExpenseReports = lazy(() => import('@/pages/ExpenseReports'));
const ExpenseExport = lazy(() => import('@/pages/ExpenseExport'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      refetchOnWindowFocus: false,
    },
  },
});

const LoadingFallback = () => (
  <div className="flex flex-col items-center justify-center p-12 min-h-[400px] gap-3 text-center bg-background text-foreground">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
    <span className="text-xs font-semibold text-muted-foreground">Loading section...</span>
  </div>
);

function AppRoutes() {
  const { user, isLoading } = useAuth();

  useEffect(() => {
    // Disable seedData as it relied on Dexie
    // seedData().catch(console.error);
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />
          <span className="text-xs font-semibold text-muted-foreground">Loading Finney...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-background text-foreground" />}>
        <Login />
      </Suspense>
    );
  }

  return (
    <Layout>
      <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <Switch>
            <Route path="/" component={OverviewDashboard} />
            <Route path="/login">
              <Redirect to="/" />
            </Route>
            <Route path="/investments" component={Dashboard} />
            <Route path="/portfolios" component={Portfolios} />
            <Route path="/holdings" component={Holdings} />
            <Route path="/transactions" component={Transactions} />
            <Route path="/import" component={ImportPage} />
            <Route path="/export" component={ExportPage} />
            <Route path="/tax-breakdown" component={Distributions} />
            <Route path="/reports" component={Reports} />
            <Route path="/contributions" component={Contributions} />
            <Route path="/sell-calculator" component={SellCalculator} />
            <Route path="/target-allocation" component={TargetAllocation} />
            <Route path="/settings" component={SettingsPage} />
            <Route path="/banking" component={BankingAccounts} />
            <Route path="/ledger" component={Ledger} />
            <Route path="/categories" component={Categories} />
            <Route path="/expense-reports" component={ExpenseReports} />
            <Route path="/import-expenses" component={ExpenseImport} />
            <Route path="/export-expenses" component={ExpenseExport} />
            <Route path="/admin" component={Admin} />
            <Route path="/iframe/:itemId" component={IframeViewer} />
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      </ErrorBoundary>
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <PrivacyProvider>
            <DensityProvider>
              <TooltipProvider>
                <AuthProvider>
                  <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
                    <AppRoutes />
                  </WouterRouter>
                </AuthProvider>
                <Toaster />
              </TooltipProvider>
            </DensityProvider>
          </PrivacyProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
