import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { 
  Building2, 
  ArrowLeft, 
  Users, 
  Eye, 
  EyeOff, 
  Shield, 
  Loader2, 
  AlertCircle,
  Image as ImageIcon,
  X,
  Settings,
  UserMinus,
  RefreshCw,
  Copy,
  Check,
  LogOut
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatDistanceToNow, format } from "date-fns";
import type { CheckIn } from "@shared/schema";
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

interface CommunityDetails {
  id: string;
  name: string;
  description: string | null;
  visibilityMode: string;
  inviteCode: string;
  inviteLinkToken: string | null;
  isActive: boolean;
  memberCount: number;
  role: string;
  visibilityExplanation: string;
  isOrganisation?: boolean;
}

interface FeedItem extends CheckIn {
  userName: string;
  userAvatar: string | null;
}

interface CommunityMember {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  role: string;
  joinedAt: string;
}

export default function CommunityDetail() {
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"feed" | "members" | "settings">("feed");
  const [checkInNote, setCheckInNote] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<"GREEN" | "AMBER" | "RED" | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<CommunityMember | null>(null);
  const [showRotateInviteDialog, setShowRotateInviteDialog] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const { data: community, isLoading: communityLoading, error: communityError } = useQuery<CommunityDetails>({
    queryKey: ["/api/communities", id],
    enabled: !!id && !!user,
  });

  const { data: feed, isLoading: feedLoading } = useQuery<FeedItem[]>({
    queryKey: ["/api/communities", id, "feed"],
    enabled: !!id && !!user && activeTab === "feed",
  });

  const { data: members, isLoading: membersLoading } = useQuery<CommunityMember[]>({
    queryKey: ["/api/communities", id, "members"],
    enabled: !!id && !!user && (activeTab === "members" || activeTab === "settings"),
  });

  const isManager = community?.role === "MANAGER";

  const checkInMutation = useMutation({
    mutationFn: async (data: { status: string; note: string }) => {
      const res = await apiRequest("POST", `/api/communities/${id}/checkins`, data);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Check-in recorded" });
      setSelectedStatus(null);
      setCheckInNote("");
      queryClient.invalidateQueries({ queryKey: ["/api/communities", id, "feed"] });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Could not check in", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: async () => {
      // An organisation is shown in this list as a synthetic community, but it
      // has no membership row, so the community leave route always answered
      // "you are not a member of this community". Orgs have their own route.
      const res = community?.isOrganisation
        ? await apiRequest("POST", "/api/org/leave")
        : await apiRequest("POST", `/api/communities/${id}/leave`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Left community" });
      setLocation("/communities");
      queryClient.invalidateQueries({ queryKey: ["/api/communities"] });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Could not leave", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      const res = await apiRequest("DELETE", `/api/communities/${id}/members/${memberId}`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Member removed" });
      setMemberToRemove(null);
      queryClient.invalidateQueries({ queryKey: ["/api/communities", id, "members"] });
      queryClient.invalidateQueries({ queryKey: ["/api/communities", id] });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Could not remove member", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const rotateInviteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/communities/${id}/rotate-invite`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Invite code updated" });
      setShowRotateInviteDialog(false);
      queryClient.invalidateQueries({ queryKey: ["/api/communities", id] });
    },
    onError: (error: Error) => {
      toast({ 
        title: "Could not rotate invite", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const handleCheckIn = () => {
    if (selectedStatus) {
      checkInMutation.mutate({ status: selectedStatus, note: checkInNote });
    }
  };

  const copyInviteCode = async () => {
    if (community?.inviteCode) {
      await navigator.clipboard.writeText(community.inviteCode);
      setCopiedCode(true);
      toast({ title: "Invite code copied" });
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "GREEN": return "bg-emerald-500";
      case "AMBER": return "bg-amber-500";
      case "RED": return "bg-red-500";
      default: return "bg-gray-500";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "GREEN": return "Great";
      case "AMBER": return "OK";
      case "RED": return "Need Support";
      default: return status;
    }
  };

  if (communityLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (communityError || !community) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-md mx-auto text-center py-12">
          <AlertCircle className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
          <h2 className="text-xl font-headline font-bold mb-2">Community not found</h2>
          <p className="text-muted-foreground mb-4">
            You may not have access to this community.
          </p>
          <Button onClick={() => setLocation("/communities")} data-testid="button-back-to-communities">
            Back to Communities
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20">
      <div className="p-6 max-w-md mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <Button 
            size="icon" 
            variant="ghost" 
            onClick={() => setLocation("/communities")}
            data-testid="button-back"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-xl font-headline font-bold" data-testid="text-community-name">
              {community.name}
            </h1>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Users className="w-4 h-4" />
              <span>{community.memberCount} members</span>
              {isManager && (
                <Badge variant="secondary" className="ml-2">
                  <Shield className="w-3 h-3 mr-1" />
                  Manager
                </Badge>
              )}
            </div>
          </div>
        </div>

        <Card className="bg-muted/50" data-testid="card-visibility-info">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              {community.visibilityMode === "ALL_SEE_ALL" ? (
                <Eye className="w-5 h-5 text-muted-foreground mt-0.5" />
              ) : (
                <EyeOff className="w-5 h-5 text-muted-foreground mt-0.5" />
              )}
              <div>
                <p className="font-medium text-sm">
                  {community.visibilityMode === "ALL_SEE_ALL" ? "Open Visibility" : "Manager-Only Visibility"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {community.visibilityExplanation}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex bg-muted rounded-full p-1">
          <button
            className={`flex-1 py-2 px-4 rounded-full text-sm font-medium transition-colors ${
              activeTab === "feed" 
                ? "bg-primary text-primary-foreground" 
                : "text-muted-foreground"
            }`}
            onClick={() => setActiveTab("feed")}
            data-testid="tab-feed"
          >
            Feed
          </button>
          {(community.visibilityMode === "ALL_SEE_ALL" || isManager) && (
            <button
              className={`flex-1 py-2 px-4 rounded-full text-sm font-medium transition-colors ${
                activeTab === "members" 
                  ? "bg-primary text-primary-foreground" 
                  : "text-muted-foreground"
              }`}
              onClick={() => setActiveTab("members")}
              data-testid="tab-members"
            >
              Members
            </button>
          )}
          {isManager && (
            <button
              className={`flex-1 py-2 px-4 rounded-full text-sm font-medium transition-colors ${
                activeTab === "settings" 
                  ? "bg-primary text-primary-foreground" 
                  : "text-muted-foreground"
              }`}
              onClick={() => setActiveTab("settings")}
              data-testid="tab-settings"
            >
              Settings
            </button>
          )}
        </div>

        {activeTab === "feed" && (
          <div className="space-y-4">
            <Card data-testid="card-check-in">
              <CardContent className="p-4 space-y-3">
                <p className="font-medium text-sm">How are you doing?</p>
                <div className="flex gap-2">
                  <Button
                    variant={selectedStatus === "GREEN" ? "default" : "outline"}
                    className={`flex-1 ${selectedStatus === "GREEN" ? "bg-emerald-500 hover:bg-emerald-600" : ""}`}
                    onClick={() => setSelectedStatus("GREEN")}
                    data-testid="button-status-green"
                  >
                    Great
                  </Button>
                  <Button
                    variant={selectedStatus === "AMBER" ? "default" : "outline"}
                    className={`flex-1 ${selectedStatus === "AMBER" ? "bg-amber-500 hover:bg-amber-600" : ""}`}
                    onClick={() => setSelectedStatus("AMBER")}
                    data-testid="button-status-amber"
                  >
                    OK
                  </Button>
                  <Button
                    variant={selectedStatus === "RED" ? "default" : "outline"}
                    className={`flex-1 ${selectedStatus === "RED" ? "bg-red-500 hover:bg-red-600" : ""}`}
                    onClick={() => setSelectedStatus("RED")}
                    data-testid="button-status-red"
                  >
                    Need Support
                  </Button>
                </div>
                {selectedStatus && (
                  <>
                    <Textarea
                      placeholder="Add a note (optional)"
                      value={checkInNote}
                      onChange={(e) => setCheckInNote(e.target.value)}
                      className="resize-none"
                      data-testid="textarea-note"
                    />
                    <Button 
                      className="w-full"
                      onClick={handleCheckIn}
                      disabled={checkInMutation.isPending}
                      data-testid="button-submit-checkin"
                    >
                      {checkInMutation.isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin mr-2" />
                      ) : null}
                      Check In
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>

            {feedLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : feed && feed.length > 0 ? (
              <div className="space-y-3">
                {feed.map((item) => (
                  <Card key={item.id} data-testid={`card-feed-${item.id}`}>
                    <CardContent className="p-4">
                      <div className="flex items-start gap-3">
                        <Avatar className="w-10 h-10">
                          <AvatarImage src={item.userAvatar || undefined} />
                          <AvatarFallback>
                            {item.userName.split(" ").map(n => n[0]).join("").slice(0, 2)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-sm truncate">{item.userName}</p>
                            <span className={`w-2 h-2 rounded-full ${getStatusColor(item.status)}`} />
                            <span className="text-xs text-muted-foreground">
                              {getStatusLabel(item.status)}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                          </p>
                          {item.note && (
                            <p className="text-sm mt-2">{item.note}</p>
                          )}
                          {item.imageUrl && (
                            <button
                              onClick={() => setLightboxImage(item.imageUrl)}
                              className="mt-2 rounded-lg overflow-hidden"
                              data-testid={`button-view-image-${item.id}`}
                            >
                              <img 
                                src={item.imageUrl} 
                                alt="Check-in" 
                                className="max-h-32 rounded-lg object-cover"
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground" data-testid="empty-feed">
                <p className="font-medium">No check-ins yet</p>
                <p className="text-sm">Be the first to check in!</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "members" && (
          <div className="space-y-3">
            {membersLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : members && members.length > 0 ? (
              members.map((member) => (
                <Card key={member.id} data-testid={`card-member-${member.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                      <Avatar className="w-10 h-10">
                        <AvatarImage src={member.avatarUrl || undefined} />
                        <AvatarFallback>
                          {member.firstName[0]}{member.lastName[0]}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium truncate">
                            {member.firstName} {member.lastName}
                          </p>
                          {member.role === "MANAGER" && (
                            <Badge variant="secondary" className="text-xs">
                              <Shield className="w-3 h-3 mr-1" />
                              Manager
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Joined {formatDistanceToNow(new Date(member.joinedAt), { addSuffix: true })}
                        </p>
                      </div>
                      {isManager && member.id !== user?.id && member.role !== "MANAGER" && (
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setMemberToRemove(member)}
                          data-testid={`button-remove-member-${member.id}`}
                        >
                          <UserMinus className="w-4 h-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))
            ) : (
              <div className="text-center py-8 text-muted-foreground" data-testid="empty-members">
                <p className="font-medium">No members visible</p>
                <p className="text-sm">Member visibility is restricted</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "settings" && isManager && (
          <div className="space-y-4">
            <Card data-testid="card-invite-settings">
              <CardContent className="p-4 space-y-4">
                <div>
                  <p className="font-medium text-sm mb-2">Invite Code</p>
                  <div className="flex gap-2">
                    <div className="flex-1 bg-muted rounded-md px-3 py-2 font-mono text-sm">
                      {community.inviteCode}
                    </div>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={copyInviteCode}
                      data-testid="button-copy-invite"
                    >
                      {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Share this code with people you want to invite
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => setShowRotateInviteDialog(true)}
                  data-testid="button-rotate-invite"
                >
                  <RefreshCw className="w-4 h-4" />
                  Generate New Invite Code
                </Button>
              </CardContent>
            </Card>

            <Card data-testid="card-danger-zone">
              <CardContent className="p-4">
                <p className="font-medium text-sm text-destructive mb-3">Danger Zone</p>
                <Button
                  variant="outline"
                  className="w-full border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground gap-2"
                  onClick={() => setShowLeaveDialog(true)}
                  data-testid="button-leave-community"
                >
                  <LogOut className="w-4 h-4" />
                  Leave Community
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        {!isManager && activeTab === "feed" && (
          <Button
            variant="outline"
            className="w-full gap-2 border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
            onClick={() => setShowLeaveDialog(true)}
            data-testid="button-leave-community-member"
          >
            <LogOut className="w-4 h-4" />
            Leave Community
          </Button>
        )}
      </div>

      <Dialog open={!!lightboxImage} onOpenChange={() => setLightboxImage(null)}>
        <DialogContent 
          className="max-w-lg p-0 overflow-hidden bg-black/90"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setLightboxImage(null);
            }
          }}
        >
          <Button
            size="icon"
            variant="ghost"
            className="absolute top-4 right-4 z-50 w-12 h-12 rounded-full bg-black/70 text-white hover:bg-black/90 border border-white/30"
            onClick={() => setLightboxImage(null)}
            data-testid="button-close-lightbox"
          >
            <X className="w-7 h-7" />
          </Button>
          {lightboxImage && (
            <img src={lightboxImage} alt="Full size" className="w-full" />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={showLeaveDialog} onOpenChange={setShowLeaveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave Community?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to leave {community.name}? You'll need to be re-invited to join again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-leave">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => leaveMutation.mutate()}
              disabled={leaveMutation.isPending}
              data-testid="button-confirm-leave"
            >
              {leaveMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : null}
              Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!memberToRemove} onOpenChange={() => setMemberToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Member?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove {memberToRemove?.firstName} {memberToRemove?.lastName} from this community?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-remove">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => memberToRemove && removeMemberMutation.mutate(memberToRemove.id)}
              disabled={removeMemberMutation.isPending}
              data-testid="button-confirm-remove"
            >
              {removeMemberMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : null}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showRotateInviteDialog} onOpenChange={setShowRotateInviteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Generate New Invite Code?</AlertDialogTitle>
            <AlertDialogDescription>
              This will invalidate the current invite code. Anyone with the old code won't be able to join.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-rotate">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => rotateInviteMutation.mutate()}
              disabled={rotateInviteMutation.isPending}
              data-testid="button-confirm-rotate"
            >
              {rotateInviteMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : null}
              Generate New Code
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
