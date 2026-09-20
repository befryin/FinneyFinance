import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle, Home } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-[70vh] w-full flex items-center justify-center bg-transparent p-6">
      <Card className="w-full max-w-md border-border/40 shadow-lg bg-card/60 backdrop-blur-sm">
        <CardContent className="pt-6 text-center space-y-4">
          <div className="flex flex-col items-center justify-center gap-2">
            <div className="p-3 rounded-full bg-red-500/10 text-red-500 mb-1">
              <AlertCircle className="h-8 w-8" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">404 Page Not Found</h1>
          </div>

          <p className="text-sm text-muted-foreground">
            The page you are looking for does not exist or has moved.
          </p>

          <div className="pt-2">
            <Link href="/">
              <Button className="gap-2">
                <Home className="h-4 w-4" />
                Return to Overview
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
