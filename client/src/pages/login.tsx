import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/queryClient";
import { loginSchema, type LoginData } from "@shared/schema";
import { Loader2, Phone, Lock } from "lucide-react";
import { Logo } from "@/components/logo";
import { isNativePlatform, openExternalLink } from "@/lib/capacitor";

// Where to land after signing in, when the user was sent to log in part-way
// through something. Internal paths only, so the parameter can't bounce anyone
// off to another site.
function nextPath(): string | null {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) return null;
  return next;
}

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const { setUser, setActiveRole, setNeedsRoleSelection } = useAuth();
  const { toast } = useToast();

  const form = useForm<LoginData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      mobile: "",
      password: "",
    },
  });

  const loginMutation = useMutation({
    mutationFn: async (data: LoginData) => {
      const res = await apiRequest("POST", "/api/auth/login", data);
      return res.json();
    },
    onSuccess: async (data) => {
      setUser(data.user, data.token);

      if (data.requirePasswordReset) {
        toast({
          title: "Password reset required",
          description: "Please set a new password to continue.",
        });
        setLocation("/reset-password");
        return;
      }
      
      if (data.user.role === "ADMIN") {
        toast({
          title: "Welcome back!",
          description: "You're now logged in.",
        });
        setLocation("/admin");
        return;
      }
      
      // Managers always choose their role at each sign-in
      if (data.isManager) {
        // Clear any stored role so they must choose fresh
        localStorage.removeItem("cc_active_role");
        setActiveRole(null);
        setNeedsRoleSelection(true);
        setLocation("/role-selection");
        return;
      }
      
      // Non-managers go directly to home, unless they were sent here mid-task
      // (e.g. accepting a family invite) and need to land back on it.
      setActiveRole("MEMBER");
      toast({
        title: "Welcome back!",
        description: "You're now logged in.",
      });
      setLocation(nextPath() || "/home");
    },
    onError: (error: Error) => {
      toast({
        title: "Login failed",
        description: error.message || "Please check your credentials.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: LoginData) => {
    loginMutation.mutate(data);
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center">
          <div className="flex justify-center mb-4">
            <Logo size="md" />
          </div>
          <h1 className="text-2xl font-headline font-bold text-foreground">Welcome back</h1>
          <p className="text-sm text-muted-foreground mt-2">
            Sign in to check in with your people
          </p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="mobile"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mobile number or username</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                      <Input
                        {...field}
                        type="text"
                        placeholder="07700 900000"
                        className="pl-10 h-12"
                        data-testid="input-mobile"
                      />
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Password</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                      <Input
                        {...field}
                        type="password"
                        placeholder="Enter your password"
                        className="pl-10 h-12"
                        data-testid="input-password"
                      />
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button
              type="submit"
              className="w-full h-12"
              disabled={loginMutation.isPending}
              data-testid="button-login"
            >
              {loginMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Signing in...
                </>
              ) : (
                "Sign in"
              )}
            </Button>
          </form>
        </Form>

        <div className="text-center space-y-2">
          <p className="text-sm text-muted-foreground">
            <Link href="/forgot-password" className="text-primary font-medium hover:underline" data-testid="link-forgot-password">
              Forgotten your password?
            </Link>
          </p>
          {isNativePlatform() ? (
            <p className="text-sm text-muted-foreground">
              Don't have an account?{" "}
              <button
                type="button"
                onClick={() => openExternalLink("https://app.check-inapp.com/register")}
                className="text-primary font-medium hover:underline"
              >
                Register at app.check-inapp.com
              </button>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Don't have an account?{" "}
              <Link href="/register" className="text-primary font-medium hover:underline">
                Create account
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
