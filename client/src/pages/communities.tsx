import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Building2, Search, ChevronRight, UserPlus, MoreVertical, Loader2, KeyRound, Clock, Send, History, Bell, BellOff, UserMinus, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatDistanceToNow } from "date-fns";
import type { PersonalConnection, User, Community, PendingInvite, CheckIn } from "@shared/schema";
import { format } from "date-fns";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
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
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";

type TabType = "employer" | "personal";

interface ConnectionWithUser extends PersonalConnection {
  connectedUser?: User;
  connectedUserId?: string;
}

export default function Communities() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabType>("personal");
  const [searchQuery, setSearchQuery] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const { toast } = useToast();
  const [menuConnection, setMenuConnection] = useState<ConnectionWithUser | null>(null);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [connectionToRemove, setConnectionToRemove] = useState<ConnectionWithUser | null>(null);
  const [historyConnection, setHistoryConnection] = useState<ConnectionWithUser | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);
  const [resendingConnectionId, setResendingConnectionId] = useState<string | null>(null);

  const { data: historyCheckIns, isLoading: historyLoading } = useQuery<CheckIn[]>({
    queryKey: ["/api/checkins", historyConnection?.connectedUser?.id],
    enabled: !!historyConnection?.connectedUser?.id,
  });

  const { data: connections } = useQuery<ConnectionWithUser[]>({
    queryKey: ["/api/connections"],
    enabled: !!user,
    refetchOnWindowFocus: true,
  });

  const { data: communities } = useQuery<Community[]>({
    queryKey: ["/api/communities"],
    enabled: !!user,
  });

  const { data: pendingInvites } = useQuery<PendingInvite[]>({
    queryKey: ["/api/invites/pending"],
    enabled: !!user,
    refetchOnWindowFocus: true,
    refetchInterval: 30000, // Auto-refresh every 30 seconds to catch registrations
  });

  interface SentConnection {
    id: string;
    userAId: string;
    userBId: string;
    status: string;
    createdAt: string;
    targetUser?: {
      id: string;
      username: string;
      firstName: string;
      lastName: string;
      avatarUrl: string | null;
    };
  }

  const { data: sentConnections } = useQuery<SentConnection[]>({
    queryKey: ["/api/connections/sent"],
    enabled: !!user,
  });

  const reinviteMutation = useMutation({
    mutationFn: async (invite: PendingInvite) => {
      setResendingInviteId(invite.id);
      const res = await apiRequest("POST", "/api/invites/resend", { 
        inviteId: invite.id 
      });
      return res.json();
    },
    onSuccess: (data) => {
      setResendingInviteId(null);
      toast({
        title: "Invite resent",
        description: data.message || "SMS invitation sent again",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/invites/pending"] });
    },
    onError: (error: Error) => {
      setResendingInviteId(null);
      toast({
        title: "Could not resend",
        description: error.message || "Please try again later",
        variant: "destructive",
      });
    },
  });

  const resendConnectionRequestMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      setResendingConnectionId(connectionId);
      const res = await apiRequest("POST", `/api/connections/${connectionId}/resend`);
      return res.json();
    },
    onSuccess: (data) => {
      setResendingConnectionId(null);
      toast({
        title: "Request resent",
        description: data.message || "Reminder sent to accept your request",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/connections/sent"] });
    },
    onError: (error: Error) => {
      setResendingConnectionId(null);
      toast({
        title: "Could not resend",
        description: error.message || "Please try again later",
        variant: "destructive",
      });
    },
  });

  const joinCommunityMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/communities/join", { inviteCode: code });
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Success",
        description: data.message || "You've joined the community",
      });
      setInviteCode("");
      queryClient.invalidateQueries({ queryKey: ["/api/communities"] });
    },
    onError: (error: Error) => {
      toast({
        title: "Unable to join",
        description: error.message || "Please check the code and try again",
        variant: "destructive",
      });
    },
  });

  const handleJoinCommunity = () => {
    if (inviteCode.trim()) {
      joinCommunityMutation.mutate(inviteCode.trim());
    }
  };

  const { data: alertSubscriptions = [] } = useQuery<{ id: number; subscriberId: number; targetUserId: number; active: boolean }[]>({
    queryKey: ["/api/alerts"],
    enabled: !!user,
  });

  const isSubscribedToUser = (userId: string) => {
    return alertSubscriptions.some(sub => String(sub.targetUserId) === userId && sub.active);
  };

  const toggleAlertMutation = useMutation({
    mutationFn: async ({ targetUserId, isSubscribed }: { targetUserId: string; isSubscribed: boolean }) => {
      if (isSubscribed) {
        await apiRequest("DELETE", `/api/alert-subscriptions/${targetUserId}`);
      } else {
        await apiRequest("POST", "/api/alert-subscriptions", { targetUserId });
      }
    },
    onSuccess: (_, { isSubscribed }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/alert-subscriptions"] });
      toast({
        title: isSubscribed ? "Alerts turned off" : "Alerts enabled",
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
      toast({
        title: "Connection removed",
      });
      setRemoveDialogOpen(false);
      setConnectionToRemove(null);
    },
  });

  const getDisplayName = (connUser?: User) => {
    if (!connUser) return "Unknown";
    return `${connUser.firstName} ${connUser.lastName}`.trim() || connUser.username;
  };

  const pendingConnections = connections?.filter(c => c.status === "PENDING") || [];
  const acceptedConnections = connections?.filter(c => c.status === "ACCEPTED") || [];
  
  const filteredConnections = acceptedConnections.filter(c => {
    if (!searchQuery) return true;
    const name = c.connectedUser ? `${c.connectedUser.firstName} ${c.connectedUser.lastName}` : "";
    return name.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div className="min-h-screen bg-background pb-20">
      <div className="p-6 max-w-md mx-auto space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-headline font-bold" data-testid="text-communities-title">
            Communities
          </h1>
        </div>

        <div className="flex bg-muted rounded-full p-1">
          <button
            className={`flex-1 py-2 px-4 rounded-full text-sm font-medium transition-colors ${
              activeTab === "personal"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground"
            }`}
            onClick={() => setActiveTab("personal")}
            data-testid="tab-personal-connections"
          >
            Personal Connections
          </button>
          <button
            className={`flex-1 py-2 px-4 rounded-full text-sm font-medium transition-colors ${
              activeTab === "employer"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground"
            }`}
            onClick={() => setActiveTab("employer")}
            data-testid="tab-employer-communities"
          >
            Community Connections
          </button>
        </div>

        {activeTab === "employer" ? (
          <div className="space-y-4">
            <Card data-testid="card-join-community">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-muted-foreground" />
                  <p className="text-sm font-medium text-foreground">Join a Community</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Enter the invite code provided by your community
                </p>
                <div className="flex gap-2">
                  <Input
                    placeholder="Enter invite code"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    className="flex-1"
                    data-testid="input-invite-code"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleJoinCommunity();
                      }
                    }}
                  />
                  <Button
                    onClick={handleJoinCommunity}
                    disabled={!inviteCode.trim() || joinCommunityMutation.isPending}
                    data-testid="button-join-community"
                  >
                    {joinCommunityMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      "Join"
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-3">
              {communities && communities.length > 0 ? (
                communities.map((community) => (
                  <Link key={community.id} href={`/communities/${community.id}`}>
                    <Card className="hover-elevate cursor-pointer" data-testid={`card-community-${community.id}`}>
                      <CardContent className="p-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center">
                            <Building2 className="w-6 h-6 text-primary" />
                          </div>
                          <div className="flex-1">
                            <p className="font-medium text-foreground">{community.name}</p>
                            <p className="text-sm text-muted-foreground">
                              {(community as any).memberCount || 0} members
                            </p>
                          </div>
                          <ChevronRight className="w-5 h-5 text-muted-foreground" />
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                ))
              ) : (
                <div className="text-center py-8 text-muted-foreground" data-testid="empty-communities">
                  <Building2 className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p className="font-medium">No communities yet</p>
                  <p className="text-sm">Enter an invite code above to join your community</p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search connections..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
                data-testid="input-search-connections"
              />
            </div>

            {!searchQuery && pendingConnections.length > 0 && (
              <Card className="bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800" data-testid="card-pending-requests">
                <CardContent className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex-1">
                      <p className="font-medium text-foreground">Pending Requests</p>
                      <p className="text-sm text-muted-foreground">
                        Connection requests waiting
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-amber-500 text-white text-xs flex items-center justify-center font-medium">
                        {pendingConnections.length}
                      </span>
                      <ChevronRight className="w-5 h-5 text-muted-foreground" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <Link href="/invite">
              <Button 
                className="w-full gap-2 bg-primary/10 text-primary border-primary/20 hover:bg-primary/20" 
                variant="outline"
                data-testid="button-invite-connection"
              >
                <UserPlus className="w-4 h-4" />
                Invite Connection
              </Button>
            </Link>

            {!searchQuery && sentConnections && sentConnections.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Send className="w-4 h-4" />
                  Awaiting Acceptance ({sentConnections.length})
                </p>
                {sentConnections.map((conn) => (
                  <Card key={conn.id} className="border-dashed" data-testid={`card-sent-connection-${conn.id}`}>
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="w-12 h-12">
                          <AvatarImage src={conn.targetUser?.avatarUrl || undefined} />
                          <AvatarFallback className="bg-muted text-muted-foreground">
                            {conn.targetUser?.firstName?.[0] || "?"}
                            {conn.targetUser?.lastName?.[0] || ""}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-foreground truncate">
                            {conn.targetUser ? `${conn.targetUser.firstName} ${conn.targetUser.lastName}`.trim() : "Unknown"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Request sent {formatDistanceToNow(new Date(conn.createdAt), { addSuffix: true })}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          onClick={() => resendConnectionRequestMutation.mutate(conn.id)}
                          disabled={resendingConnectionId === conn.id}
                          data-testid={`button-resend-connection-${conn.id}`}
                        >
                          {resendingConnectionId === conn.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          Remind
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {!searchQuery && pendingInvites && pendingInvites.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  Invited - Awaiting Registration ({pendingInvites.length})
                </p>
                {pendingInvites.map((invite) => (
                  <Card key={invite.id} className="border-dashed" data-testid={`card-pending-invite-${invite.id}`}>
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="w-12 h-12">
                          <AvatarFallback className="bg-muted text-muted-foreground">
                            {invite.inviteeName.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-foreground truncate">{invite.inviteeName}</p>
                          <p className="text-xs text-muted-foreground">
                            Invited {formatDistanceToNow(new Date(invite.createdAt), { addSuffix: true })}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          onClick={() => reinviteMutation.mutate(invite)}
                          disabled={resendingInviteId === invite.id}
                          data-testid={`button-reinvite-${invite.id}`}
                        >
                          {resendingInviteId === invite.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          Resend
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            <div className="space-y-2">
              {filteredConnections.map((connection) => (
                <Card key={connection.id} data-testid={`card-connection-${connection.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                      <Avatar className="w-12 h-12">
                        <AvatarImage src={connection.connectedUser?.avatarUrl || undefined} />
                        <AvatarFallback>
                          {connection.connectedUser?.firstName?.[0] || "?"}
                          {connection.connectedUser?.lastName?.[0] || ""}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1">
                        <p className="font-medium text-foreground">
                          {connection.connectedUser 
                            ? `${connection.connectedUser.firstName} ${connection.connectedUser.lastName}`
                            : "Unknown"}
                        </p>
                      </div>
                      {connection.connectedUser && isSubscribedToUser(connection.connectedUser.id) && (
                        <Bell className="w-4 h-4 text-primary" data-testid={`icon-bell-${connection.id}`} />
                      )}
                      <Button 
                        size="icon" 
                        variant="ghost" 
                        type="button"
                        onClick={() => setMenuConnection(connection)}
                        data-testid={`button-connection-menu-${connection.id}`}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}

              {filteredConnections.length === 0 && acceptedConnections.length === 0 && (!pendingInvites || pendingInvites.length === 0) && (
                <div className="text-center py-8 text-muted-foreground">
                  <p>No connections yet</p>
                  <p className="text-sm">Invite friends and family to get started</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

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
                if (menuConnection) {
                  setHistoryConnection(menuConnection);
                }
                setMenuConnection(null);
              }}
              data-testid="menu-history"
            >
              <History className="w-4 h-4 mr-2" />
              View history
            </Button>
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                if (menuConnection?.connectedUser) {
                  toggleAlertMutation.mutate({ 
                    targetUserId: menuConnection.connectedUser.id, 
                    isSubscribed: isSubscribedToUser(menuConnection.connectedUser.id)
                  });
                }
                setMenuConnection(null);
              }}
              data-testid="menu-alerts"
            >
              {menuConnection?.connectedUser && isSubscribedToUser(menuConnection.connectedUser.id) ? (
                <>
                  <BellOff className="w-4 h-4 mr-2" />
                  Turn off alerts
                </>
              ) : (
                <>
                  <Bell className="w-4 h-4 mr-2" />
                  Get alerts when struggling
                </>
              )}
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

      <Sheet open={!!historyConnection} onOpenChange={(open) => !open && setHistoryConnection(null)}>
        <SheetContent side="bottom" className="pb-safe h-[70vh]">
          <SheetHeader>
            <SheetTitle>
              {historyConnection?.connectedUser ? `${getDisplayName(historyConnection.connectedUser)}'s Check-ins` : "Check-in History"}
            </SheetTitle>
          </SheetHeader>
          <div className="mt-4 overflow-y-auto max-h-[calc(70vh-100px)]">
            {historyLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : !historyCheckIns || historyCheckIns.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <p>No check-ins yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                {historyCheckIns.map((checkIn) => (
                  <div 
                    key={checkIn.id} 
                    className="flex items-start gap-3 p-3 rounded-md bg-muted/50"
                    data-testid={`history-checkin-${checkIn.id}`}
                  >
                    <div 
                      className={`w-4 h-4 rounded-full mt-0.5 flex-shrink-0 ${
                        checkIn.status === "GREEN" ? "bg-emerald-500" :
                        checkIn.status === "AMBER" ? "bg-amber-500" :
                        "bg-red-500"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">
                          {checkIn.status === "GREEN" ? "Great" :
                           checkIn.status === "AMBER" ? "OK" :
                           "Need Support"}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {format(new Date(checkIn.createdAt), "d MMM yyyy, h:mm a")}
                        </span>
                      </div>
                      {checkIn.note && (
                        <p className="text-sm text-muted-foreground mt-1">{checkIn.note}</p>
                      )}
                      {checkIn.imageUrl && (
                        <img 
                          src={checkIn.imageUrl} 
                          alt="Check-in photo" 
                          className="mt-2 rounded-md max-w-full max-h-32 object-cover cursor-pointer hover:opacity-90 transition-opacity"
                          onClick={() => setLightboxImage(checkIn.imageUrl)}
                          data-testid={`image-checkin-${checkIn.id}`}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={!!lightboxImage} onOpenChange={(open) => !open && setLightboxImage(null)}>
        <DialogContent 
          className="max-w-[95vw] max-h-[95vh] p-0 bg-black/95 border-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setLightboxImage(null);
            }
          }}
        >
          <button
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 z-50 w-12 h-12 rounded-full bg-black/70 text-white hover:bg-black/90 border border-white/30 flex items-center justify-center transition-colors"
            data-testid="button-close-lightbox"
          >
            <X className="w-7 h-7" />
          </button>
          {lightboxImage && (
            <img
              src={lightboxImage}
              alt="Full size check-in photo"
              className="w-full h-full object-contain max-h-[90vh]"
              data-testid="image-lightbox"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
