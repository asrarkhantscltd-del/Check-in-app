import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { 
  Users, 
  Activity, 
  Building2,
  Loader2,
  LogOut,
  BarChart3,
  UserMinus,
  Copy,
  Home
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { format } from "date-fns";
import type { CheckIn } from "@shared/schema";

interface OrgDashboardData {
  organisation: {
    id: string;
    name: string;
    type: string;
    inviteCode: string;
    createdAt: string;
  };
  stats: {
    totalMembers: number;
    activeMembers: number;
    checkInBreakdown: { green: number; amber: number; red: number };
  };
}

interface MemberWithCheckIn {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  latestCheckIn: CheckIn | null;
}

interface CheckInWithUser extends CheckIn {
  userName: string;
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    GREEN: "bg-green-500/20 text-green-700 dark:text-green-400",
    AMBER: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
    RED: "bg-red-500/20 text-red-700 dark:text-red-400",
  };
  return (
    <Badge className={`${colors[status] || ""} no-default-hover-elevate no-default-active-elevate`}>
      {status}
    </Badge>
  );
}

export default function OrgDashboardPage() {
  const { user, logout, setActiveRole } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [memberToRemove, setMemberToRemove] = useState<MemberWithCheckIn | null>(null);

  const { data: dashboard, isLoading: loadingDashboard } = useQuery<OrgDashboardData>({
    queryKey: ["/api/org/dashboard"],
    enabled: !!user && (user.role === "ORG_MANAGER" || user.role === "ADMIN"),
  });

  const { data: members, isLoading: loadingMembers } = useQuery<MemberWithCheckIn[]>({
    queryKey: ["/api/org/members"],
    enabled: !!user && (user.role === "ORG_MANAGER" || user.role === "ADMIN"),
  });

  const { data: checkIns, isLoading: loadingCheckIns } = useQuery<CheckInWithUser[]>({
    queryKey: ["/api/org/checkins"],
    enabled: !!user && (user.role === "ORG_MANAGER" || user.role === "ADMIN"),
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      const res = await apiRequest("DELETE", `/api/org/members/${memberId}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/org/members"] });
      queryClient.invalidateQueries({ queryKey: ["/api/org/dashboard"] });
      setMemberToRemove(null);
      toast({
        title: "Member removed",
        description: "The member has been removed from your community.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't remove member",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleLogout = () => {
    logout();
    setLocation("/login");
  };

  const copyInviteCode = () => {
    if (dashboard?.organisation.inviteCode) {
      navigator.clipboard.writeText(dashboard.organisation.inviteCode);
      toast({
        title: "Copied",
        description: "Invite code copied to clipboard.",
      });
    }
  };

  if (!user || (user.role !== "ORG_MANAGER" && user.role !== "ADMIN")) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md mx-4">
          <CardContent className="pt-6 text-center">
            <p className="text-muted-foreground">You don't have access to this page.</p>
            <Button className="mt-4" onClick={() => setLocation("/login")}>
              Go to Login
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loadingDashboard) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md mx-4">
          <CardContent className="pt-6 text-center">
            <p className="text-muted-foreground">You're not assigned to any community.</p>
            <Button className="mt-4" onClick={() => setLocation("/home")}>
              Go Home
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20">
      <header className="sticky top-0 z-50 bg-background border-b">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-headline font-bold text-foreground flex items-center gap-2 truncate">
              <Building2 className="w-5 h-5 flex-shrink-0" />
              <span className="truncate">{dashboard.organisation.name}</span>
            </h1>
            <p className="text-xs text-muted-foreground">Community Dashboard</p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <Button variant="outline" size="sm" onClick={() => {
              setActiveRole("MEMBER");
              setLocation("/home");
            }} data-testid="button-switch-to-member" className="px-2">
              <Home className="w-4 h-4 mr-1" />
              <span className="hidden sm:inline">Member</span>
            </Button>
            <Button variant="ghost" size="icon" onClick={handleLogout} data-testid="button-org-logout">
              <LogOut className="w-5 h-5" />
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 py-4">
        <div className="flex items-center gap-2 mb-4">
          <span className="text-sm text-muted-foreground">Invite code:</span>
          <code className="px-2 py-1 bg-muted rounded text-sm font-mono">
            {dashboard.organisation.inviteCode}
          </code>
          <Button size="icon" variant="ghost" onClick={copyInviteCode} data-testid="button-copy-invite">
            <Copy className="w-4 h-4" />
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Users className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{dashboard.stats.totalMembers}</p>
                  <p className="text-xs text-muted-foreground">Members</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-green-500/10">
                  <Activity className="w-5 h-5 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{dashboard.stats.activeMembers}</p>
                  <p className="text-xs text-muted-foreground">Active (7d)</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="text-center">
                <div className="flex justify-center gap-2 text-lg font-bold">
                  <span className="text-green-600">{dashboard.stats.checkInBreakdown.green}</span>
                  <span className="text-muted-foreground">/</span>
                  <span className="text-amber-600">{dashboard.stats.checkInBreakdown.amber}</span>
                  <span className="text-muted-foreground">/</span>
                  <span className="text-red-600">{dashboard.stats.checkInBreakdown.red}</span>
                </div>
                <p className="text-xs text-muted-foreground">G / A / R (30d)</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10">
                  <BarChart3 className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold">
                    {dashboard.stats.totalMembers > 0 
                      ? Math.round((dashboard.stats.activeMembers / dashboard.stats.totalMembers) * 100)
                      : 0}%
                  </p>
                  <p className="text-xs text-muted-foreground">Engagement</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <Tabs defaultValue="members" className="w-full">
          <TabsList className="w-full mb-4">
            <TabsTrigger value="members" className="flex-1" data-testid="tab-members">
              Members
            </TabsTrigger>
            <TabsTrigger value="checkins" className="flex-1" data-testid="tab-checkins">
              Check-ins
            </TabsTrigger>
          </TabsList>

          <TabsContent value="members">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Community Members</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingMembers ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    {members?.map((member) => (
                      <div 
                        key={member.id} 
                        className="flex items-center justify-between gap-4 p-3 rounded-lg bg-muted/50"
                        data-testid={`member-row-${member.id}`}
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <Avatar className="w-10 h-10">
                            {member.avatarUrl && <AvatarImage src={member.avatarUrl} />}
                            <AvatarFallback>
                              {member.firstName[0]}{member.lastName[0]}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="font-medium truncate">{member.firstName} {member.lastName}</p>
                            <p className="text-sm text-muted-foreground">
                              {member.latestCheckIn 
                                ? format(new Date(member.latestCheckIn.createdAt), "MMM d")
                                : "No check-ins yet"}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {member.latestCheckIn && (
                            <StatusBadge status={member.latestCheckIn.status} />
                          )}
                          <Button 
                            size="icon" 
                            variant="ghost"
                            onClick={() => setMemberToRemove(member)}
                            data-testid={`button-remove-member-${member.id}`}
                          >
                            <UserMinus className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    ))}
                    {members?.length === 0 && (
                      <div className="text-center py-8">
                        <p className="text-muted-foreground mb-2">No members yet</p>
                        <p className="text-sm text-muted-foreground">
                          Share your invite code <strong>{dashboard.organisation.inviteCode}</strong> to add members.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="checkins">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Recent Check-ins</CardTitle>
              </CardHeader>
              <CardContent>
                {loadingCheckIns ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    {checkIns?.slice(0, 50).map((item) => (
                      <div 
                        key={item.id} 
                        className="flex items-center justify-between gap-4 p-3 rounded-lg bg-muted/50"
                        data-testid={`checkin-row-${item.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{item.userName}</p>
                          <p className="text-sm text-muted-foreground">
                            {format(new Date(item.createdAt), "MMM d, yyyy 'at' h:mm a")}
                          </p>
                          {item.note && (
                            <p className="text-sm text-muted-foreground mt-1 truncate">
                              {item.note}
                            </p>
                          )}
                        </div>
                        <StatusBadge status={item.status} />
                      </div>
                    ))}
                    {checkIns?.length === 0 && (
                      <p className="text-center text-muted-foreground py-4">No check-ins yet</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      <AlertDialog open={!!memberToRemove} onOpenChange={() => setMemberToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Member</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove {memberToRemove?.firstName} {memberToRemove?.lastName} from your community? They will still keep their account but will no longer be part of {dashboard.organisation.name}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => memberToRemove && removeMemberMutation.mutate(memberToRemove.id)}
              className="bg-destructive text-destructive-foreground"
            >
              {removeMemberMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : null}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
