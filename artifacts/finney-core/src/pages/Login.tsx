import { useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { apiFetch } from "../lib/api";
import { useLocation } from "wouter";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const { login } = useAuth();
  const [, setLocation] = useLocation();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const endpoint = isRegistering ? "/auth/register" : "/auth/login";
      const res = await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      login(res.token, res.user);
      setLocation("/");
    } catch (err: any) {
      setError(err.message || `Failed to ${isRegistering ? "register" : "login"}`);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Card className="w-[400px]">
        <form onSubmit={handleLogin}>
          <CardHeader>
            <CardTitle className="text-2xl text-center">{isRegistering ? "Create Finney Account" : "Login to Finney"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <div className="text-red-500 text-sm">{error}</div>}
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input id="username" value={username} onChange={e => setUsername(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col space-y-4">
            <Button type="submit" className="w-full">{isRegistering ? "Register" : "Sign In"}</Button>
            <Button type="button" variant="link" onClick={() => setIsRegistering(!isRegistering)}>
              {isRegistering ? "Already have an account? Sign In" : "Need an account? Register"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
