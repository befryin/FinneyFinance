import { Switch, Route, Router as WouterRouter } from 'wouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useEffect } from 'react';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import Login from '@/pages/Login';
import Admin from '@/pages/Admin';
import Layout from '@/components/Layout';
import { seedData } from '@/lib/seedData';
import OverviewDashboard from '@/pages/OverviewDashboard';
import Dashboard from '@/pages/Dashboard';
import Portfolios from '@/pages/Portfolios';
import Holdings from '@/pages/Holdings';
import Transactions from '@/pages/Transactions';
import ImportPage from '@/pages/Import';
import ExportPage from '@/pages/Export';
import Distributions from '@/pages/Distributions';
import Reports from '@/pages/Reports';
import Contributions from '@/pages/Contributions';
import SettingsPage from '@/pages/Settings';
import SellCalculator from '@/pages/SellCalculator';
import TargetAllocation from '@/pages/TargetAllocation';
import NotFound from '@/pages/not-found';
import IframeViewer from '@/pages/IframeViewer';

// Expense Tracking Pages
import BankingAccounts from '@/pages/BankingAccounts';
import Ledger from '@/pages/Ledger';
import Categories from '@/pages/Categories';
import ExpenseImport from '@/pages/ExpenseImport';
import ExpenseReports from '@/pages/ExpenseReports';
import ExpenseExport from '@/pages/ExpenseExport';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      refetchOnWindowFocus: false,
    },
  },
});

function AppRoutes() {
  const { user, isLoading } = useAuth();

  useEffect(() => {
    // Disable seedData as it relied on Dexie
    // seedData().catch(console.error);
  }, []);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  }

  if (!user) {
    return <Login />;
  }

  return (
    <Layout>
      <Switch>
        <Route path="/" component={OverviewDashboard} />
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
    </Layout>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <AppRoutes />
          </WouterRouter>
        </AuthProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
