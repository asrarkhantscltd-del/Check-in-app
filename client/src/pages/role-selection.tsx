import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Shield, User, Building2 } from "lucide-react";

interface ManagedCommunity {
  id: string;
  name: string;
  organisationName: string;
}

export default function RoleSelection() {
  const { user, setActiveRole, activeRole, setNeedsRoleSelection } = useAuth();
  const [, setLocation] = useLocation();
  const [isSelecting, setIsSelecting] = useState(false);
  const [hasRedirected, setHasRedirected] = useState(false);

  const { data: managedCommunities, isLoading, isFetched } = useQuery<ManagedCommunity[]>({
    queryKey: ["/api/communities/managed"],
    enabled: !!user,
  });

  const isOrgManager = user?.role === "ORG_MANAGER";
  const hasManagedCommunities = managedCommunities && managedCommunities.length > 0;
  const shouldShowRoleSelection = isOrgManager || hasManagedCommunities;

  const getManagerDestination = () => {
    if (isOrgManager) {
      return "/org-dashboard";
    }
    return "/communities";
  };

  useEffect(() => {
    if (hasRedirected) return;
    
    if (activeRole) {
      setHasRedirected(true);
      setNeedsRoleSelection(false);
      if (activeRole === "MANAGER") {
        setLocation(getManagerDestination());
      } else {
        setLocation("/home");
      }
    }
  }, [activeRole, setLocation, setNeedsRoleSelection, hasRedirected, isOrgManager]);

  useEffect(() => {
    if (hasRedirected || isLoading || !isFetched) return;
    
    if (!shouldShowRoleSelection) {
      setHasRedirected(true);
      setActiveRole("MEMBER");
      setNeedsRoleSelection(false);
      setLocation("/home");
    }
  }, [shouldShowRoleSelection, isLoading, isFetched, setActiveRole, setNeedsRoleSelection, setLocation, hasRedirected]);

  useEffect(() => {
    if (!user && !hasRedirected) {
      setHasRedirected(true);
      setLocation("/login");
    }
  }, [user, setLocation, hasRedirected]);

  if (!user || hasRedirected) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!shouldShowRoleSelection) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const handleSelectRole = (role: "MANAGER" | "MEMBER") => {
    setIsSelecting(true);
    setActiveRole(role);
    setNeedsRoleSelection(false);
    if (role === "MANAGER") {
      setLocation(getManagerDestination());
    } else {
      setLocation("/home");
    }
  };

  const getManagerDescription = () => {
    if (isOrgManager) {
      return "You're a community manager. How would you like to sign in?";
    }
    if (hasManagedCommunities) {
      return `You manage ${managedCommunities!.length} ${managedCommunities!.length === 1 ? "community" : "communities"}. How would you like to sign in?`;
    }
    return "How would you like to sign in?";
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-headline font-bold">Welcome back, {user.firstName}!</h1>
          <p className="text-muted-foreground">
            {getManagerDescription()}
          </p>
        </div>

        <div className="space-y-4">
          <Card 
            className="cursor-pointer hover-elevate transition-all"
            onClick={() => !isSelecting && handleSelectRole("MANAGER")}
            data-testid="card-role-manager"
          >
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Shield className="w-5 h-5 text-primary" />
                Sign in as Manager
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-sm">
                {isOrgManager 
                  ? "Access your Community Dashboard to view and manage members, see check-ins and wellbeing status."
                  : "View and manage your community's members. See check-ins from people in your care. Access manager dashboard."
                }
              </CardDescription>
              {hasManagedCommunities && (
                <div className="mt-3 space-y-1">
                  {managedCommunities!.map((c) => (
                    <div key={c.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Building2 className="w-3 h-3" />
                      <span>{c.name} ({c.organisationName})</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card 
            className="cursor-pointer hover-elevate transition-all"
            onClick={() => !isSelecting && handleSelectRole("MEMBER")}
            data-testid="card-role-member"
          >
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <User className="w-5 h-5 text-primary" />
                Sign in as Member
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-sm">
                Use Check-In for yourself. Record your own wellbeing check-ins and connect with family and friends.
              </CardDescription>
            </CardContent>
          </Card>
        </div>

        {isSelecting && (
          <div className="flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        )}

        <p className="text-xs text-center text-muted-foreground">
          You can switch roles by signing out and signing back in.
        </p>
      </div>
    </div>
  );
}
