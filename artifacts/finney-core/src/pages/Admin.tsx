import { useAuth } from "../contexts/AuthContext";
import { UserAdminSettings } from "@/components/UserAdminSettings";

export default function Admin() {
  const { user } = useAuth();

  if (user?.role !== "admin") {
    return (
      <div className="p-8 text-center text-red-500 font-medium">
        Access Denied: Admin Only
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto p-4 md:p-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Admin Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage system users, authentication roles, and account permissions.
        </p>
      </div>
      <UserAdminSettings />
    </div>
  );
}
