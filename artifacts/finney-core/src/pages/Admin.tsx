import { useState, useEffect } from "react";
import { useAuth } from "../contexts/AuthContext";
import { apiFetch } from "../lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function Admin() {
  const { user } = useAuth();
  const [users, setUsers] = useState<any[]>([]);

  useEffect(() => {
    if (user?.role === "admin") {
      apiFetch("/admin/users").then(setUsers).catch(console.error);
    }
  }, [user]);

  if (user?.role !== "admin") {
    return <div className="p-8 text-center text-red-500">Access Denied: Admin Only</div>;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Admin Dashboard</h1>
      <Card>
        <CardHeader>
          <CardTitle>System Users</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {users.map(u => (
              <li key={u.id} className="p-4 border rounded flex justify-between items-center">
                <div>
                  <div className="font-bold">{u.username}</div>
                  <div className="text-sm text-muted-foreground">Role: {u.role}</div>
                </div>
                <Button variant="outline" size="sm">Edit Permissions</Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
