import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Users, MoreVertical, History, Bell, BellOff, UserMinus, Check, X, Clock, Send } from "lucide-react";
import { useLocation, Link } from "wouter";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Logo } from "@/components/logo";
import { NotificationInbox } from "@/components/notification-inbox";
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
import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

interface Connection {
  id: string;
  userAId: string;
  userBId: string;
  status: string;
  connectedUser?: {
    id: string;
    username: string;
    firstName?: string;
    lastName?: string;
    avatarUrl?: string;
  };
}

interface PendingConnection {
  id: string;
  userAId: string;
  userBId: string;
  status: string;
  requesterUser?: {
    id: string;
    username: string;
    firstName?: string;
    lastName?: string;
    avatarUrl?: string;
  };
}

interface AlertSubscription {
  id: string;
  subscriberUserId: string;
  targetUserId: string;
  active: boolean;
}

interface SentInvite {
  id: string;
  inviteeName: string;
  inviteeMobile: string;
  createdAt: string;
  expiresAt: string;
  status: string;
}

interface HistoryCheckIn {
  id: string;
  status: string;
  note?: string;
  imageUrl?: string;
  createdAt: string;
}

export default function ConnectionsPage() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [connectionToRemove, setConnectionToRemove] = useState<Connection | null>(null);
  const [menuConnection, setMenuConnection] = useState<Connection | null>(null);
  const [historyConnection, setHistoryConnection] = useState<Connection | null>(null);

  const { data: connections = [], isLoading } = useQuery<Connection[]>({
    queryKey: ["/api/connections"],
  });

  const { data: pendingConnections = [] } = useQuery<PendingConnection[]>({
    queryKey: ["/api/connections/pending"],
  });

  const { data: alertSubscriptions = [] } = useQuery<AlertSubscription[]>({
    queryKey: ["/api/alert-subscriptions"],
  });

  const { data: sentInvites = [] } = useQuery<SentInvite[]>({
    queryKey: ["/api/invites/pending"],
    refetchOnMount: "always",
  });

  const { data: historyCheckIns = [], isLoading: historyLoading } = useQuery<HistoryCheckIn[]>({
    queryKey: ["/api/users", historyConnection?.connectedUser?.id, "checkins"],
    enabled: !!historyConnection?.connectedUser?.id,
  });

  const acceptConnectionMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      await apiRequest("POST", `/api/connections/${connectionId}/accept`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections/pending"] });
      toast({
        title: "Connection accepted",
        description: "You are now connected!",
      });
    },
  });

  const declineConnectionMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      await apiRequest("POST", `/api/connections/${connectionId}/decline`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/connections/pending"] });
      toast({
        title: "Connection declined",
      });
    },
  });

  const toggleAlertMutation = useMutation({
    mutationFn: async ({ targetUserId, isSubscribed }: { targetUserId: string; isSubscribed: boolean }) => {
      if (isSubscribed) {
        await apiRequest("DELETE", `/api/alert-subscriptions/${targetUserId}`);
      } else {
        await apiRequest("POST", "/api/alert-subscriptions", { targetUserId });
      }
    },
    onSuccess: (_, { isSubscribed, targetUserId }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/alert-subscriptions"] });
      toast({
        title: isSubscribed ? "Alerts turned off" : "Alerts turned on",
        description: isSubscribed 
          ? "You won't be notified when they're struggling" 
          : "You'll be notified when they check in as struggling",
      });
    },
  });

  const removeConnectionMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      await apiRequest("DELETE", `/api/connections/${connectionId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      setRemoveDialogOpen(false);
      setConnectionToRemove(null);
      toast({
        title: "Connection removed",
        description: "You are no longer connected with this person.",
      });
    },
  });

  const resendInviteMutation = useMutation({
    mutationFn: async (inviteId: string) => {
      // The id goes in the body. There is no /api/invites/:id/resend route, so
      // this button 404'd on every tap.
      await apiRequest("POST", "/api/invites/resend", { inviteId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/invites/pending"] });
      toast({
        title: "Invite resent",
        description: "They'll receive another SMS with the invite link.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't resend invite",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const isSubscribedToUser = (targetUserId: string) => {
    return alertSubscriptions.some(sub => sub.targetUserId === targetUserId && sub.active);
  };

  const getDisplayName = (connectedUser: Connection["connectedUser"]) => {
    if (!connectedUser) return "";
    if (connectedUser.firstName || connectedUser.lastName) {
      return `${connectedUser.firstName || ""} ${connectedUser.lastName || ""}`.trim();
    }
    return connectedUser.username;
  };

  const getTimeAgo = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);
    
    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return "yesterday";
    return `${diffDays}d ago`;
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className="min-h-screen bg-background pb-20 pt-4">
      <div className="max-w-md mx-auto px-4">
        <div className="flex items-center justify-between mb-4">
          <Logo size="sm" />
          <div className="flex items-center gap-2">
            <NotificationInbox />
            <Link href="/invite">
              <Button size="icon" variant="ghost" data-testid="button-invite-connection">
                <UserPlus className="w-5 h-5" />
              </Button>
            </Link>
          </div>
        </div>
        <h1 className="text-2xl font-headline font-bold text-foreground mb-4">My Connections</h1>

      <div className="space-y-4">
        {pendingConnections.length > 0 && (
          <Card className="p-4 border-primary/20">
            <div className="flex items-center gap-2 mb-4">
              <Bell className="w-5 h-5 text-primary" />
              <span className="font-medium">
                {pendingConnections.length} pending {pendingConnections.length === 1 ? "request" : "requests"}
              </span>
            </div>
            <div className="space-y-3">
              {pendingConnections.map((pending) => {
                const requester = pending.requesterUser;
                if (!requester) return null;
                const displayName = getDisplayName(requester as Connection["connectedUser"]);

                return (
                  <div
                    key={pending.id}
                    className="flex items-center gap-3 p-3 rounded-lg bg-muted/50"
                    data-testid={`pending-${pending.id}`}
                  >
                    <Avatar className="w-12 h-12">
                      <AvatarImage src={requester.avatarUrl} />
                      <AvatarFallback className="bg-primary/10 text-primary">
                        {getInitials(displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{displayName}</p>
                      <p className="text-sm text-muted-foreground">wants to connect</p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => declineConnectionMutation.mutate(pending.id)}
                        disabled={declineConnectionMutation.isPending}
                        data-testid={`button-decline-${pending.id}`}
                      >
                        <X className="w-4 h-4" />
                      </Button>
                      <Button
                        size="icon"
                        onClick={() => acceptConnectionMutation.mutate(pending.id)}
                        disabled={acceptConnectionMutation.isPending}
                        data-testid={`button-accept-${pending.id}`}
                      >
                        <Check className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {sentInvites.length > 0 && (
          <Card className="p-4 border-muted">
            <div className="flex items-center gap-2 mb-4">
              <Clock className="w-5 h-5 text-muted-foreground" />
              <span className="font-medium">
                {sentInvites.length} awaiting registration
              </span>
            </div>
            <div className="space-y-3">
              {sentInvites.map((invite) => (
                <div
                  key={invite.id}
                  className="flex items-center gap-3 p-3 rounded-lg bg-muted/30"
                  data-testid={`sent-invite-${invite.id}`}
                >
                  <Avatar className="w-12 h-12">
                    <AvatarFallback className="bg-muted text-muted-foreground">
                      {getInitials(invite.inviteeName)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{invite.inviteeName}</p>
                    <p className="text-sm text-muted-foreground">
                      Invited {getTimeAgo(invite.createdAt)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => resendInviteMutation.mutate(invite.id)}
                    disabled={resendInviteMutation.isPending}
                    data-testid={`button-resend-${invite.id}`}
                  >
                    <Send className="w-3 h-3 mr-1" />
                    Resend
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card className="p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-muted-foreground" />
              <span className="font-medium">
                {connections.length} {connections.length === 1 ? "connection" : "connections"}
              </span>
            </div>
            <Button
              size="sm"
              onClick={() => setLocation("/invite")}
              data-testid="button-invite-new"
            >
              <UserPlus className="w-4 h-4 mr-2" />
              Invite
            </Button>
          </div>

          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 p-3 animate-pulse">
                  <div className="w-12 h-12 rounded-full bg-muted" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-muted rounded w-1/3" />
                    <div className="h-3 bg-muted rounded w-1/4" />
                  </div>
                </div>
              ))}
            </div>
          ) : connections.length === 0 ? (
            <div className="text-center py-8">
              <Users className="w-12 h-12 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground mb-4">
                You haven't connected with anyone yet
              </p>
              <Button onClick={() => setLocation("/invite")} data-testid="button-invite-empty">
                <UserPlus className="w-4 h-4 mr-2" />
                Invite friends & family
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {connections.map((connection) => {
                const connectedUser = connection.connectedUser;
                if (!connectedUser) return null;
                const displayName = getDisplayName(connectedUser);
                const hasAlerts = isSubscribedToUser(connectedUser.id);

                return (
                  <div
                    key={connection.id}
                    className="flex items-center gap-3 p-3 rounded-lg hover-elevate"
                    data-testid={`connection-${connection.id}`}
                  >
                    <Avatar className="w-12 h-12">
                      <AvatarImage src={connectedUser.avatarUrl} />
                      <AvatarFallback className="bg-primary/10 text-primary">
                        {getInitials(displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{displayName}</p>
                      <p className="text-sm text-muted-foreground truncate">
                        @{connectedUser.username}
                      </p>
                    </div>
                    <div 
                      className="flex items-center gap-2 cursor-pointer"
                      onClick={() => {
                        toggleAlertMutation.mutate({ 
                          targetUserId: connectedUser.id, 
                          isSubscribed: hasAlerts
                        });
                      }}
                      data-testid={`alert-toggle-${connection.id}`}
                    >
                      <Checkbox 
                        checked={hasAlerts}
                        disabled={toggleAlertMutation.isPending}
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                      />
                      <Bell className={`w-4 h-4 ${hasAlerts ? 'text-primary' : 'text-muted-foreground'}`} />
                    </div>
                    <Button 
                      size="icon" 
                      variant="ghost"
                      type="button"
                      onClick={() => setMenuConnection(connection)}
                      data-testid={`button-menu-${connection.id}`}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
      </div>

      <AlertDialog open={removeDialogOpen} onOpenChange={setRemoveDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove connection?</AlertDialogTitle>
            <AlertDialogDescription>
              You will no longer see {connectionToRemove?.connectedUser ? getDisplayName(connectionToRemove.connectedUser) : "this person"}'s check-ins and they won't see yours.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-remove">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => connectionToRemove && removeConnectionMutation.mutate(connectionToRemove.id)}
              className="bg-destructive text-destructive-foreground"
              data-testid="button-confirm-remove"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Sheet open={!!menuConnection} onOpenChange={(open) => !open && setMenuConnection(null)}>
        <SheetContent side="bottom" className="pb-safe">
          <SheetHeader>
            <SheetTitle>
              {menuConnection?.connectedUser ? getDisplayName(menuConnection.connectedUser) : "Options"}
            </SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-2 mt-4">
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                setHistoryConnection(menuConnection);
                setMenuConnection(null);
              }}
              data-testid="menu-history"
            >
              <History className="w-4 h-4 mr-2" />
              View history
            </Button>
            <Button
              variant="ghost"
              className="justify-start text-destructive"
              onClick={() => {
                if (menuConnection) {
                  setConnectionToRemove(menuConnection);
                  setRemoveDialogOpen(true);
                }
                setMenuConnection(null);
              }}
              data-testid="menu-remove"
            >
              <UserMinus className="w-4 h-4 mr-2" />
              Remove connection
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={!!historyConnection} onOpenChange={(open) => !open && setHistoryConnection(null)}>
        <SheetContent side="bottom" className="pb-safe max-h-[70vh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>
              {historyConnection?.connectedUser ? `${getDisplayName(historyConnection.connectedUser)}'s check-ins` : "Check-in history"}
            </SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-3">
            {historyLoading ? (
              <div className="text-center py-8 text-muted-foreground">Loading...</div>
            ) : historyCheckIns.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">No check-ins yet</div>
            ) : (
              historyCheckIns.map((checkIn) => {
                const statusColors: Record<string, string> = {
                  GREEN: "text-green-500",
                  AMBER: "text-amber-500", 
                  RED: "text-red-500",
                };
                const statusLabels: Record<string, string> = {
                  GREEN: "Great",
                  AMBER: "OK",
                  RED: "Need support",
                };
                return (
                  <div
                    key={checkIn.id}
                    className="p-3 rounded-lg bg-muted/30 space-y-1"
                    data-testid={`history-checkin-${checkIn.id}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`font-medium ${statusColors[checkIn.status] || ""}`}>
                        {statusLabels[checkIn.status] || checkIn.status}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        {getTimeAgo(checkIn.createdAt)}
                      </span>
                    </div>
                    {checkIn.note && (
                      <p className="text-sm text-muted-foreground">{checkIn.note}</p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
