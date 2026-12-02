import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckIn } from "@shared/schema";
import { StatusBadge } from "@/components/status-badge";
import type { CheckInStatus } from "@shared/schema";
import { Link } from "wouter";
import { CircleCheck, Users, Phone, ChevronRight, X, UserPlus, Check, Loader2 } from "lucide-react";
import { NotificationInbox } from "@/components/notification-inbox";
import { format } from "date-fns";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface PendingConnection {
  id: number;
  userAId: number;
  userBId: number;
  status: string;
  requesterUser: {
    id: number;
    username: string;
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
  } | null;
}

function WelcomePopup({ hasSeenWelcome }: { hasSeenWelcome: boolean }) {
  const { refreshUser } = useAuth();
  
  // Check localStorage once on mount to determine initial state
  const [isOpen, setIsOpen] = useState(() => {
    const localDismissed = typeof window !== 'undefined' && localStorage.getItem("cc_welcome_dismissed") === "true";
    return !hasSeenWelcome && !localDismissed;
  });

  const handleClose = async () => {
    setIsOpen(false);
    // Immediately save to localStorage as a fallback
    localStorage.setItem("cc_welcome_dismissed", "true");
    
    try {
      console.log("[Welcome] Calling API to mark welcome as seen...");
      const response = await apiRequest("POST", "/api/user/welcome-seen");
      const data = await response.json();
      console.log("[Welcome] API response:", data);
      await refreshUser();
      console.log("[Welcome] User refreshed");
    } catch (error) {
      console.error("[Welcome] Failed to mark welcome as seen:", error);
      // localStorage fallback already set, so popup won't show again
    }
  };

  // Check localStorage fallback too
  const localDismissed = typeof window !== 'undefined' && localStorage.getItem("cc_welcome_dismissed") === "true";
  if (hasSeenWelcome || localDismissed) {
    return null;
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-welcome">
        <DialogHeader>
          <DialogTitle className="text-xl" data-testid="text-welcome-title">
            Welcome to Check-In
          </DialogTitle>
          <DialogDescription data-testid="text-welcome-description">
            Your wellbeing check-in companion
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4">
          <div className="space-y-3 text-sm text-muted-foreground" data-testid="text-welcome-content">
            <p>
              Check-In helps you stay connected with the people who matter most.
              Check in daily with a simple Green, Amber, or Red status to let
              your trusted connections know how you're doing.
            </p>
            <p>
              If someone you're connected to is having a hard time, you'll know,
              and they'll know you're there.
            </p>
          </div>

          <Button 
            className="w-full" 
            onClick={handleClose}
            data-testid="button-welcome-close"
          >
            Get Started
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Home() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: todayCheckIn, isLoading } = useQuery<CheckIn | null>({
    queryKey: ["/api/checkins/today"],
  });

  const { data: pendingConnections = [], isLoading: pendingLoading } = useQuery<PendingConnection[]>({
    queryKey: ["/api/connections/pending"],
  });

  const acceptConnectionMutation = useMutation({
    mutationFn: async (connectionId: number) => {
      await apiRequest("POST", `/api/connections/${connectionId}/accept`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections/pending"] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      toast({
        title: "Connection accepted",
        description: "You are now connected!",
      });
    },
    onError: () => {
      toast({
        title: "Failed to accept",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const declineConnectionMutation = useMutation({
    mutationFn: async (connectionId: number) => {
      await apiRequest("POST", `/api/connections/${connectionId}/decline`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/connections/pending"] });
      toast({
        title: "Connection declined",
      });
    },
    onError: () => {
      toast({
        title: "Failed to decline",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  };

  return (
    <div className="min-h-screen bg-background pb-20">
      {user && <WelcomePopup hasSeenWelcome={user.hasSeenWelcome ?? false} />}
      <div className="p-6 max-w-md mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold" data-testid="text-greeting">
              {getGreeting()}, {user?.firstName || "there"}
            </h1>
            <p className="text-muted-foreground">
              {format(new Date(), "EEEE, MMMM d")}
            </p>
          </div>
          <NotificationInbox />
        </div>

        {/* Pending Connection Requests - Show prominently at top */}
        {pendingConnections.length > 0 && (
          <Card className="border-primary/50 bg-primary/5" data-testid="card-pending-connections">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-primary" />
                <CardTitle className="text-base font-medium">
                  Connection {pendingConnections.length === 1 ? 'Request' : 'Requests'}
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingConnections.map((conn) => (
                <div 
                  key={conn.id} 
                  className="flex items-center justify-between gap-3 p-3 bg-background rounded-md"
                  data-testid={`pending-connection-${conn.id}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="h-10 w-10 flex-shrink-0">
                      <AvatarImage src={conn.requesterUser?.avatarUrl || undefined} />
                      <AvatarFallback>
                        {conn.requesterUser?.firstName?.[0] || '?'}
                        {conn.requesterUser?.lastName?.[0] || ''}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="font-medium truncate" data-testid={`text-requester-name-${conn.id}`}>
                        {conn.requesterUser?.firstName} {conn.requesterUser?.lastName}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        wants to connect with you
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2 flex-shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => declineConnectionMutation.mutate(conn.id)}
                      disabled={declineConnectionMutation.isPending}
                      data-testid={`button-decline-${conn.id}`}
                    >
                      {declineConnectionMutation.isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <X className="w-4 h-4" />
                      )}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => acceptConnectionMutation.mutate(conn.id)}
                      disabled={acceptConnectionMutation.isPending}
                      data-testid={`button-accept-${conn.id}`}
                    >
                      {acceptConnectionMutation.isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          <Check className="w-4 h-4 mr-1" />
                          Accept
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card data-testid="card-today-status">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-medium">Today's Check-In</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="h-16 animate-pulse bg-muted rounded-md" />
            ) : todayCheckIn ? (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <StatusBadge status={todayCheckIn.status as CheckInStatus} size="lg" />
                  <div>
                    <p className="font-medium">
                      {todayCheckIn.status === "GREEN" && "Great"}
                      {todayCheckIn.status === "AMBER" && "OK"}
                      {todayCheckIn.status === "RED" && "Need Support"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {format(new Date(todayCheckIn.createdAt), "h:mm a")}
                    </p>
                  </div>
                </div>
                <Link href="/check-in">
                  <Button variant="ghost" size="sm" data-testid="button-update-checkin">
                    Check in again
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-muted-foreground">You haven't checked in today</p>
                <Link href="/check-in">
                  <Button className="w-full" data-testid="button-checkin-now">Check In Now</Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-3 gap-3">
          <Link href="/check-in">
            <Card className="hover-elevate cursor-pointer" data-testid="card-quick-checkin">
              <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <CircleCheck className="w-6 h-6 text-primary" />
                </div>
                <span className="text-sm font-medium">Check In</span>
              </CardContent>
            </Card>
          </Link>

          <Link href="/feed">
            <Card className="hover-elevate cursor-pointer" data-testid="card-quick-feed">
              <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <Users className="w-6 h-6 text-primary" />
                </div>
                <span className="text-sm font-medium">Feed</span>
              </CardContent>
            </Card>
          </Link>

          <Link href="/helplines">
            <Card className="hover-elevate cursor-pointer" data-testid="card-quick-helplines">
              <CardContent className="p-4 flex flex-col items-center justify-center text-center gap-2">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <Phone className="w-6 h-6 text-primary" />
                </div>
                <span className="text-sm font-medium">Helplines</span>
              </CardContent>
            </Card>
          </Link>
        </div>

        <Card data-testid="card-connections-summary">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-medium">Your Connections</CardTitle>
              <Link href="/feed">
                <Button variant="ghost" size="sm" className="gap-1" data-testid="button-view-all">
                  View all
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground text-sm">
              Stay connected with your trusted friends and family. See how they're doing in the Feed.
            </p>
          </CardContent>
        </Card>
      </div>

    </div>
  );
}
