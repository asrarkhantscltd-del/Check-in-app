import { useState, useRef } from "react";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { 
  User, 
  Bell, 
  Moon, 
  Sun, 
  LogOut, 
  ChevronRight,
  Shield,
  HelpCircle,
  CreditCard,
  Clock,
  Camera,
  Loader2,
  Trash2,
  ExternalLink,
  Building2,
  Check,
  LayoutDashboard,
  Users,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Send,
  Heart
} from "lucide-react";
import { Logo } from "@/components/logo";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { openExternalLink, isNativePlatform } from "@/lib/capacitor";
import { getManagementUrl, restorePurchases } from "@/lib/revenuecat";
import { useLocation } from "wouter";
import { format, differenceInDays } from "date-fns";
import type { Subscription, ReminderPreference } from "@shared/schema";

export default function SettingsPage() {
  const { user, logout, setUser, setActiveRole } = useAuth();
  const { theme, themeMode, setThemeMode } = useTheme();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [showFamilyInviteDialog, setShowFamilyInviteDialog] = useState(false);
  const [showLeaveFamilyDialog, setShowLeaveFamilyDialog] = useState(false);
  const [familyInviteName, setFamilyInviteName] = useState("");
  const [familyInviteMobile, setFamilyInviteMobile] = useState("");
  const [memberToRemove, setMemberToRemove] = useState<{ id: string; name: string } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const { data: subscription } = useQuery<Subscription | null>({
    queryKey: ["/api/subscription"],
    enabled: !!user,
  });

  const { data: reminderPref } = useQuery<ReminderPreference>({
    queryKey: ["/api/reminders"],
    enabled: !!user,
  });

  // V1: Red SMS notification preference (default OFF)
  const { data: notificationPrefs } = useQuery<{ redSmsEnabled: boolean }>({
    queryKey: ["/api/notification-preferences"],
    enabled: !!user,
  });
  
  const redSmsEnabled = notificationPrefs?.redSmsEnabled ?? false;

  // Family plan invites (only for FAMILY plan subscribers)
  type FamilyInvite = {
    id: string;
    inviteeName: string;
    inviteeMobile: string;
    status: string;
    createdAt: string;
    expiresAt: string | null;
    joinedUserId: string | null;
  };

  type FamilyInvitesData = {
    invites: FamilyInvite[];
    slotsUsed: number;
    slotsRemaining: number;
    maxSlots: number;
    canManage: boolean;
  };

  // Only the Family plan subscriber (not family members) can manage invites
  const isFamilyPlanSubscriber = subscription?.plan === "FAMILY" && subscription?.payerType === "SELF";
  // Someone else is paying for this account, so they can leave the plan.
  const isFamilyMember =
    subscription?.payerType === "SPONSOR" && !!subscription?.payerId && subscription.payerId !== user?.id;

  const { data: familyInvites, isLoading: isLoadingFamilyInvites } = useQuery<FamilyInvitesData>({
    queryKey: ["/api/family/invites"],
    enabled: !!user && isFamilyPlanSubscriber,
  });

  const createFamilyInviteMutation = useMutation({
    mutationFn: async ({ name, mobile }: { name: string; mobile: string }) => {
      const res = await apiRequest("POST", "/api/family/invites", { name, mobile });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to send invite");
      }
      return res.json();
    },
    onSuccess: (data: { inviteeHasAccount?: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/family/invites"] });
      setShowFamilyInviteDialog(false);
      setFamilyInviteName("");
      setFamilyInviteMobile("");
      toast({
        title: "Invite sent",
        description: data?.inviteeHasAccount
          ? "They already use Check-In, so they'll sign in to accept."
          : "They'll receive a text message to join your plan.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't send invite",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const resendFamilyInviteMutation = useMutation({
    mutationFn: async (inviteId: string) => {
      const res = await apiRequest("POST", `/api/family/invites/${inviteId}/resend`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to resend invite");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family/invites"] });
      toast({
        title: "Invite resent",
        description: "A new text message has been sent.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't resend invite",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  
  const cancelFamilyInviteMutation = useMutation({
    mutationFn: async (inviteId: string) => {
      const res = await apiRequest("DELETE", `/api/family/invites/${inviteId}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family/invites"] });
      toast({ title: "Invite cancelled", description: "That slot is free again." });
    },
    onError: (error: Error) => {
      toast({ title: "Couldn't cancel the invite", description: error.message, variant: "destructive" });
    },
  });

  const leaveFamilyPlanMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/family/leave");
      return res.json();
    },
    onSuccess: () => {
      setShowLeaveFamilyDialog(false);
      queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
      queryClient.invalidateQueries({ queryKey: ["/api/account-state"] });
      toast({
        title: "You've left the family plan",
        description: "You'll need your own subscription to keep using Check-In.",
      });
    },
    onError: (error: Error) => {
      toast({ title: "Couldn't leave the plan", description: error.message, variant: "destructive" });
    },
  });

  const removeFamilyMemberMutation = useMutation({
    mutationFn: async (memberUserId: string) => {
      const res = await apiRequest("DELETE", `/api/family/members/${memberUserId}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to remove family member");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family/invites"] });
      queryClient.invalidateQueries({ queryKey: ["/api/family/members"] });
      toast({ title: "Family member removed" });
    },
    onError: (error: Error) => {
      toast({
        title: "Couldn't remove member",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const redSmsMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest("PUT", "/api/notification-preferences", { redSmsEnabled: enabled });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notification-preferences"] });
      toast({
        title: redSmsEnabled ? "SMS alerts disabled" : "SMS alerts enabled",
        description: redSmsEnabled 
          ? "You won't receive texts when connections need support" 
          : "You'll receive texts when connections need support",
      });
    },
  });

  const handleRedSmsToggle = (enabled: boolean) => {
    redSmsMutation.mutate(enabled);
  };

  const { data: managedCommunities } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/communities/managed"],
    enabled: !!user,
  });

  const isOrgManager = user?.role === "ORG_MANAGER";
  const hasManagedCommunities = managedCommunities && managedCommunities.length > 0;
  const showManagerDashboard = isOrgManager || hasManagedCommunities;

  const reminderMutation = useMutation({
    mutationFn: async (data: { enabled: boolean; time: string }) => {
      const res = await apiRequest("PUT", "/api/reminders", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
    },
  });

  const handleLogout = () => {
    logout();
    setLocation("/login");
  };

  // Open the store's native subscription management (App Store / Play).
  const handleManageSubscription = async () => {
    // Always resolves to a real destination now: the exact subscription if the
    // store knows it, otherwise that store's subscriptions page.
    try {
      await openExternalLink(await getManagementUrl());
    } catch (err) {
      console.error("Manage subscription failed to open:", err);
      toast({
        title: "Couldn't open the store",
        description:
          "Open your device's subscription settings (App Store or Google Play) to change or cancel your plan.",
        variant: "destructive",
      });
    }
  };

  const handleRestorePurchases = async () => {
    setIsRestoring(true);
    try {
      const outcome = await restorePurchases();
      if (outcome.entitled) {
        try {
          await apiRequest("POST", "/api/revenuecat/sync", {});
        } catch {
          // webhook will reconcile
        }
        queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
        queryClient.invalidateQueries({ queryKey: ["/api/account-state"] });
        toast({ title: "Subscription restored" });
      } else {
        toast({
          title: "Nothing to restore",
          description: "No active subscription was found for this store account.",
        });
      }
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmation !== "DELETE") return;
    
    setIsDeleting(true);
    try {
      await apiRequest("DELETE", "/api/account");
      toast({
        title: "Account deleted",
        description: "Your account has been permanently deleted.",
      });
      logout();
      setLocation("/login");
    } catch (error) {
      toast({
        title: "Failed to delete account",
        description: "Please try again or contact support.",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setShowDeleteDialog(false);
      setDeleteConfirmation("");
    }
  };

  const handleOpenPrivacyPolicy = () => {
    setLocation("/privacy");
  };

  const handleReminderToggle = (enabled: boolean) => {
    reminderMutation.mutate({ 
      enabled, 
      time: reminderPref?.time || "09:00" 
    });
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({
        title: "Invalid file type",
        description: "Please select an image file.",
        variant: "destructive",
      });
      return;
    }

    setIsUploadingPhoto(true);
    
    const reader = new FileReader();
    reader.onload = async (event) => {
      const avatarUrl = event.target?.result as string;
      try {
        const res = await apiRequest("PUT", "/api/user/profile", { avatarUrl });
        const updatedUser = await res.json();
        setUser(updatedUser);
        queryClient.invalidateQueries({ queryKey: ["/api/user"] });
        toast({
          title: "Photo updated",
          description: "Your profile photo has been changed.",
        });
      } catch {
        toast({
          title: "Upload failed",
          description: "Could not update your profile photo.",
          variant: "destructive",
        });
      } finally {
        setIsUploadingPhoto(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const getInitials = (firstName: string, lastName: string) => {
    return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
  };

  const getSubscriptionBadge = () => {
    if (!subscription) {
      // Admin users don't need subscriptions
      if (user?.role === "ADMIN") {
        return <Badge variant="secondary" className="text-xs">Admin account</Badge>;
      }
      return <Badge variant="outline" className="text-xs">No plan</Badge>;
    }
    
    switch (subscription.status) {
      case "TRIAL":
      case "TRIALING":
        const daysLeft = subscription.trialEndAt 
          ? Math.max(0, differenceInDays(new Date(subscription.trialEndAt), new Date()))
          : 14;
        return (
          <Badge variant="secondary" className="text-xs">
            Trial - {daysLeft} days left
          </Badge>
        );
      case "ACTIVE":
        return <Badge className="bg-green-500 text-white text-xs">Active</Badge>;
      case "GRACE":
      // PAST_DUE is what the billing-issue webhook actually writes, and it went
      // through to "Unknown" while the user still had access.
      case "PAST_DUE":
        return <Badge variant="destructive" className="text-xs">Payment problem</Badge>;
      case "EXPIRED":
      case "INACTIVE":
      case "CANCELLED":
        return <Badge variant="destructive" className="text-xs">Expired</Badge>;
      default:
        return <Badge variant="outline" className="text-xs">Unknown</Badge>;
    }
  };

  // A usable plan is one that grants access right now. Anything else (no row,
  // expired, cancelled, inactive) means the user still needs to pick a plan.
  // PAST_DUE counts: the payment failed but the store's grace period is still
  // running, which is exactly when someone needs to reach Manage subscription
  // rather than be told to choose a new plan. Once grace ends the webhook or
  // the reconciliation job writes EXPIRED and they fall through to needing one.
  const hasActivePlan =
    !!subscription &&
    ["ACTIVE", "TRIAL", "TRIALING", "GRACE", "PAST_DUE"].includes(subscription.status);
  // A covered family member has an active plan already, so this is false for
  // them. It stays true for a member whose payer lapsed: they are still marked
  // SPONSOR, but nobody is paying for them, so they need a way to pick a plan.
  const needsPlan = !hasActivePlan;

  // Only the store can cancel a store subscription, so deletion has to warn
  // rather than promise. Grandfathered Stripe subs are cancelled server-side.
  const hasStoreSubscription =
    hasActivePlan && (subscription?.store === "APP_STORE" || subscription?.store === "PLAY_STORE");
  const storeName = subscription?.store === "PLAY_STORE" ? "Google Play" : "App Store";

  if (!user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-background pb-20 pt-4">
      <div className="max-w-md mx-auto px-4">
        <div className="flex items-center justify-between mb-4">
          <Logo size="sm" />
        </div>
        <h1 className="text-2xl font-headline font-bold text-foreground mb-6">Settings</h1>

        <Card className="p-4 mb-6">
          <div className="flex items-center gap-4">
            <div className="relative">
              <input
                type="file"
                accept="image/*"
                ref={fileInputRef}
                className="hidden"
                onChange={handlePhotoChange}
                data-testid="input-avatar-upload"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="relative group"
                disabled={isUploadingPhoto}
                data-testid="button-change-avatar"
              >
                <Avatar className="w-16 h-16">
                  <AvatarImage src={user.avatarUrl || undefined} />
                  <AvatarFallback className="bg-primary text-primary-foreground text-lg font-medium">
                    {getInitials(user.firstName, user.lastName)}
                  </AvatarFallback>
                </Avatar>
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-full opacity-0 group-hover:opacity-100 transition-opacity">
                  {isUploadingPhoto ? (
                    <Loader2 className="w-5 h-5 text-white animate-spin" />
                  ) : (
                    <Camera className="w-5 h-5 text-white" />
                  )}
                </div>
              </button>
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="font-semibold text-lg text-foreground truncate">
                {user.firstName} {user.lastName}
              </h2>
              <p className="text-sm text-muted-foreground">@{user.username}</p>
              <p className="text-sm text-muted-foreground">{user.mobile}</p>
              {user.email && (
                <p className="text-sm text-muted-foreground truncate">{user.email}</p>
              )}
            </div>
            <Button 
              size="icon" 
              variant="ghost" 
              onClick={() => setLocation("/edit-profile")}
              data-testid="button-edit-profile"
            >
              <ChevronRight className="w-5 h-5" />
            </Button>
          </div>
        </Card>

        <div className="space-y-1 mb-6">
          <h3 className="text-sm font-medium text-muted-foreground px-1 mb-3">Subscription</h3>
          
          <Card className="p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CreditCard className="w-5 h-5 text-muted-foreground" />
                <div>
                  <span className="text-foreground" data-testid="text-plan-type">
                    {subscription?.payerType === "SPONSOR" 
                      ? "Family Member" 
                      : subscription?.plan === "FAMILY" 
                        ? "Family" 
                        : "Personal"}
                  </span>
                  {subscription?.payerType === "SPONSOR" ? (
                    <p className="text-xs text-muted-foreground">
                      {hasActivePlan
                        ? "Your account is paid for by your family plan holder"
                        : "The family plan covering you has ended, so you'll need your own"}
                    </p>
                  ) : subscription?.trialEndAt && subscription.status === "TRIAL" ? (
                    <p className="text-xs text-muted-foreground">
                      Ends {format(new Date(subscription.trialEndAt), "MMM d, yyyy")}
                    </p>
                  ) : null}
                </div>
              </div>
              <span data-testid="badge-subscription-status">{getSubscriptionBadge()}</span>
            </div>
          </Card>

          {/* Anyone without a live plan needs a way to get one, on either
              platform. Buying happens in the app, but the web version of
              /choose-plan explains that, which is far better than a dead end
              reading "Expired" with nothing to press. Someone who has just
              left a family plan lands here. */}
          {needsPlan && (
            <Card className="mt-1">
              <button
                type="button"
                onClick={() => setLocation("/choose-plan")}
                className="flex items-center justify-between p-4 w-full text-left hover-elevate"
                data-testid="button-choose-plan"
              >
                <div className="flex items-center gap-3">
                  <CreditCard className="w-5 h-5 text-primary" />
                  <span className="text-foreground font-medium">Choose a plan</span>
                </div>
                <ChevronRight className="w-5 h-5 text-muted-foreground" />
              </button>
            </Card>
          )}

          {isNativePlatform() && (
            <Card className="divide-y divide-border mt-1">
              {/* Only offer to manage a subscription that actually exists.
                  payerType stays SELF after a plan lapses, so this used to
                  appear for people with nothing to manage and sent them to a
                  store page that isn't there. */}
              {hasActivePlan && subscription?.payerType === "SELF" && (
                <button
                  type="button"
                  onClick={handleManageSubscription}
                  className="flex items-center justify-between p-4 w-full text-left hover-elevate"
                  data-testid="button-manage-subscription"
                >
                  <div className="flex items-center gap-3">
                    <CreditCard className="w-5 h-5 text-muted-foreground" />
                    <span className="text-foreground">Manage subscription</span>
                  </div>
                  <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </button>
              )}
              <button
                type="button"
                onClick={handleRestorePurchases}
                disabled={isRestoring}
                className="flex items-center justify-between p-4 w-full text-left hover-elevate disabled:opacity-60"
                data-testid="button-restore-purchases"
              >
                <div className="flex items-center gap-3">
                  {isRestoring ? (
                    <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />
                  ) : (
                    <RefreshCw className="w-5 h-5 text-muted-foreground" />
                  )}
                  <span className="text-foreground">Restore purchases</span>
                </div>
              </button>
            </Card>
          )}

          {/* Someone else pays for this account, so they need a way out that
              doesn't depend on the payer remembering to remove them. */}
          {isFamilyMember && (
            <Card className="mt-1">
              <button
                type="button"
                onClick={() => setShowLeaveFamilyDialog(true)}
                className="flex items-center justify-between p-4 w-full text-left hover-elevate"
                data-testid="button-leave-family-plan"
              >
                <div className="flex items-center gap-3">
                  <Users className="w-5 h-5 text-muted-foreground" />
                  <span className="text-foreground">Leave family plan</span>
                </div>
                <ChevronRight className="w-5 h-5 text-muted-foreground" />
              </button>
            </Card>
          )}
        </div>

        {/* Family Plan Management - only show for FAMILY plan subscribers (not family members) */}
        {isFamilyPlanSubscriber && (
          <div className="space-y-1 mb-6">
            <h3 className="text-sm font-medium text-muted-foreground px-1 mb-3">Family Members</h3>
            
            <Card className="p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Users className="w-5 h-5 text-muted-foreground" />
                  <div>
                    <span className="text-foreground">Family slots</span>
                    <p className="text-xs text-muted-foreground">
                      {familyInvites?.slotsUsed || 0} of {familyInvites?.maxSlots || 4} used
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => setShowFamilyInviteDialog(true)}
                  disabled={(familyInvites?.slotsRemaining || 0) <= 0 || createFamilyInviteMutation.isPending}
                  data-testid="button-add-family-member"
                >
                  <UserPlus className="w-4 h-4 mr-2" />
                  Add member
                </Button>
              </div>

              {isLoadingFamilyInvites ? (
                <div 
                  className="flex justify-center py-4"
                  data-testid="loading-family-invites"
                >
                  <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                </div>
              ) : familyInvites?.invites && familyInvites.invites.length > 0 ? (
                <div className="space-y-2">
                  {familyInvites.invites.map((invite) => (
                    <div
                      key={invite.id}
                      className="flex items-center justify-between p-3 bg-muted/50 rounded-md"
                      data-testid={`family-invite-${invite.id}`}
                    >
                      {/* min-w-0 lets the name column shrink so the controls on
                          the right always fit, whatever the status. */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Avatar className="w-8 h-8 shrink-0">
                          <AvatarFallback className="text-xs">
                            {invite.inviteeName.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <span
                            className="text-sm font-medium text-foreground block truncate"
                            data-testid={`text-invitee-name-${invite.id}`}
                          >
                            {invite.inviteeName}
                          </span>
                          <p
                            className="text-xs text-muted-foreground truncate"
                            data-testid={`text-invitee-mobile-${invite.id}`}
                          >
                            {invite.inviteeMobile}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {invite.status === "JOINED" && (
                          <>
                            <Badge
                              variant="secondary"
                              className="gap-1"
                              data-testid={`badge-status-joined-${invite.id}`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Joined
                            </Badge>
                            {invite.joinedUserId && (
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() =>
                                  setMemberToRemove({ id: invite.joinedUserId!, name: invite.inviteeName })
                                }
                                disabled={removeFamilyMemberMutation.isPending}
                                data-testid={`button-remove-member-${invite.id}`}
                                aria-label={`Remove ${invite.inviteeName}`}
                              >
                                <Trash2 className="w-4 h-4 text-destructive" />
                              </Button>
                            )}
                          </>
                        )}
                        {invite.status === "PENDING" && (
                          <>
                            <Badge
                              variant="outline"
                              className="gap-1"
                              data-testid={`badge-status-pending-${invite.id}`}
                            >
                              <Clock className="w-3 h-3" />
                              Pending
                            </Badge>
                            {/* Icon only, so a pending row has the same badge
                                plus two icons as a joined one and nothing gets
                                pushed out of the card. */}
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => resendFamilyInviteMutation.mutate(invite.id)}
                              disabled={resendFamilyInviteMutation.isPending}
                              data-testid={`button-resend-pending-${invite.id}`}
                              aria-label={`Resend invite to ${invite.inviteeName}`}
                            >
                              {resendFamilyInviteMutation.isPending ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <RefreshCw className="w-4 h-4" />
                              )}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => cancelFamilyInviteMutation.mutate(invite.id)}
                              disabled={cancelFamilyInviteMutation.isPending}
                              data-testid={`button-cancel-invite-${invite.id}`}
                              aria-label={`Cancel invite to ${invite.inviteeName}`}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </>
                        )}
                        {invite.status === "EXPIRED" && (
                          <>
                            <Badge 
                              variant="destructive" 
                              className="gap-1"
                              data-testid={`badge-status-expired-${invite.id}`}
                            >
                              <XCircle className="w-3 h-3" />
                              Expired
                            </Badge>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => resendFamilyInviteMutation.mutate(invite.id)}
                              disabled={resendFamilyInviteMutation.isPending}
                              data-testid={`button-resend-invite-${invite.id}`}
                              aria-label={`Reinvite ${invite.inviteeName}`}
                            >
                              <RefreshCw className={`w-4 h-4 ${resendFamilyInviteMutation.isPending ? 'animate-spin' : ''}`} />
                            </Button>
                            {/* Expired entries stay listed so they can be
                                re-invited, so there has to be a way to clear
                                one out too. */}
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => cancelFamilyInviteMutation.mutate(invite.id)}
                              disabled={cancelFamilyInviteMutation.isPending}
                              data-testid={`button-remove-expired-${invite.id}`}
                              aria-label={`Remove ${invite.inviteeName} from the list`}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p 
                  className="text-sm text-muted-foreground text-center py-4"
                  data-testid="text-no-family-members"
                >
                  No family members yet. Invite up to 4 people to share your plan.
                </p>
              )}
            </Card>
          </div>
        )}

        <div className="space-y-1 mb-6">
          <h3 className="text-sm font-medium text-muted-foreground px-1 mb-3">Preferences</h3>
          
          <Card className="divide-y divide-border">
            {/* V1: Theme selector with System/Light/Dark (spec section 10.1) */}
            <div className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3">
                {theme === "dark" ? (
                  <Moon className="w-5 h-5 text-muted-foreground" />
                ) : (
                  <Sun className="w-5 h-5 text-muted-foreground" />
                )}
                <span className="text-foreground">Theme</span>
              </div>
              <Select
                value={themeMode}
                onValueChange={(value: "system" | "light" | "dark") => setThemeMode(value)}
              >
                <SelectTrigger className="w-24" data-testid="select-theme">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system" data-testid="option-theme-system">System</SelectItem>
                  <SelectItem value="light" data-testid="option-theme-light">Light</SelectItem>
                  <SelectItem value="dark" data-testid="option-theme-dark">Dark</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3">
                <Bell className="w-5 h-5 text-muted-foreground" />
                <div>
                  <span className="text-foreground">Daily reminders</span>
                  {reminderPref?.enabled && (
                    <p className="text-xs text-muted-foreground">
                      At {reminderPref.time}
                    </p>
                  )}
                </div>
              </div>
              <Switch 
                checked={reminderPref?.enabled ?? true}
                onCheckedChange={handleReminderToggle}
                disabled={reminderMutation.isPending}
                data-testid="switch-reminders" 
              />
            </div>

            {reminderPref?.enabled && (
              <div className="flex items-center justify-between p-4">
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 text-muted-foreground" />
                  <span className="text-foreground">Reminder time</span>
                </div>
                <select
                  className="bg-muted rounded-md px-2 py-1 text-sm"
                  value={reminderPref?.time || "09:00"}
                  onChange={(e) => reminderMutation.mutate({ 
                    enabled: true, 
                    time: e.target.value 
                  })}
                  data-testid="select-reminder-time"
                >
                  <option value="07:00">7:00 AM</option>
                  <option value="08:00">8:00 AM</option>
                  <option value="09:00">9:00 AM</option>
                  <option value="10:00">10:00 AM</option>
                  <option value="12:00">12:00 PM</option>
                  <option value="18:00">6:00 PM</option>
                  <option value="20:00">8:00 PM</option>
                </select>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-1 mb-6">
          <h3 className="text-sm font-medium text-muted-foreground px-1 mb-3">Account</h3>
          
          <Card className="divide-y divide-border">
            <button 
              className="flex items-center justify-between w-full p-4 hover-elevate active-elevate-2 text-left"
              onClick={() => setLocation("/privacy-settings")}
              data-testid="button-privacy-settings"
            >
              <div className="flex items-center gap-3">
                <Shield className="w-5 h-5 text-muted-foreground" />
                <span className="text-foreground">Privacy & data</span>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground" />
            </button>
            
            <button 
              className="flex items-center justify-between w-full p-4 hover-elevate active-elevate-2 text-left"
              onClick={handleOpenPrivacyPolicy}
              data-testid="button-privacy-policy"
            >
              <div className="flex items-center gap-3">
                <ExternalLink className="w-5 h-5 text-muted-foreground" />
                <span className="text-foreground">Privacy policy</span>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground" />
            </button>
          </Card>
        </div>

        {showManagerDashboard && (
          <div className="space-y-1 mb-6">
            <h3 className="text-sm font-medium text-muted-foreground px-1 mb-3">Manager</h3>
            
            <Card>
              <button 
                className="flex items-center justify-between w-full p-4 hover-elevate active-elevate-2 text-left"
                onClick={() => {
                  setActiveRole("MANAGER");
                  setLocation(isOrgManager ? "/org-dashboard" : "/communities");
                }}
                data-testid="button-manager-dashboard"
              >
                <div className="flex items-center gap-3">
                  <LayoutDashboard className="w-5 h-5 text-muted-foreground" />
                  <div>
                    <span className="text-foreground">Manager Dashboard</span>
                    <p className="text-xs text-muted-foreground">
                      {isOrgManager ? "View your community dashboard" : `Manage ${managedCommunities?.length} ${managedCommunities?.length === 1 ? "community" : "communities"}`}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-muted-foreground" />
              </button>
            </Card>
          </div>
        )}

        <div className="space-y-1 mb-6">
          <h3 className="text-sm font-medium text-muted-foreground px-1 mb-3">Support</h3>
          
          <Card className="divide-y divide-border">
            <button 
              className="flex items-center justify-between w-full p-4 hover-elevate active-elevate-2 text-left"
              onClick={() => setLocation("/helplines")}
            >
              <div className="flex items-center gap-3">
                <Heart className="w-5 h-5 text-muted-foreground" />
                <span className="text-foreground">Helplines</span>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground" />
            </button>
            
            <button 
              className="flex items-center justify-between w-full p-4 hover-elevate active-elevate-2 text-left"
              onClick={() => setLocation("/help")}
              data-testid="button-help-faq"
            >
              <div className="flex items-center gap-3">
                <HelpCircle className="w-5 h-5 text-muted-foreground" />
                <span className="text-foreground">Help & FAQ</span>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground" />
            </button>
          </Card>
        </div>

        <Separator className="my-6" />

        <Button
          variant="destructive"
          className="w-full"
          onClick={handleLogout}
          data-testid="button-logout"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Log out
        </Button>

        <Separator className="my-6" />

        <div className="space-y-1 mb-6">
          <h3 className="text-sm font-medium text-destructive px-1 mb-3">Danger Zone</h3>
          
          <Card className="border-destructive/50">
            <button 
              className="flex items-center justify-between w-full p-4 hover-elevate active-elevate-2 text-left"
              onClick={() => setShowDeleteDialog(true)}
              data-testid="button-delete-account"
            >
              <div className="flex items-center gap-3">
                <Trash2 className="w-5 h-5 text-destructive" />
                <div>
                  <span className="text-destructive font-medium">Delete account</span>
                  <p className="text-xs text-muted-foreground">Permanently remove your account and all your data</p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-destructive" />
            </button>
          </Card>
        </div>

        {/* The build stamp is the commit this bundle was built from. A build
            number in the store says nothing about which web code is wrapped
            inside it, and working that out by hand has cost real time. */}
        <p className="text-xs text-center text-muted-foreground mt-6">
          Check-In &middot; Made with care
        </p>
        <p
          className="text-[10px] text-center text-muted-foreground/70 mt-1"
          data-testid="text-build-stamp"
        >
          build {__BUILD_STAMP__} &middot; {__BUILD_DATE__}
        </p>
      </div>

      <AlertDialog open={!!memberToRemove} onOpenChange={(open) => !open && setMemberToRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {memberToRemove?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              They'll lose premium access straight away and the family slot will be freed. You can
              invite someone else into the slot afterwards. To limit abuse, family changes are capped
              at about one per slot each month.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-remove-member">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (memberToRemove) removeFamilyMemberMutation.mutate(memberToRemove.id);
                setMemberToRemove(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-remove-member"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Remove member
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showLeaveFamilyDialog} onOpenChange={setShowLeaveFamilyDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave this family plan?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account stays exactly as it is, along with your check-ins and connections, but
              the subscription covering it ends straight away. You'll need your own plan to carry
              on using Check-In.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-leave-family">Stay on the plan</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => leaveFamilyPlanMutation.mutate()}
              disabled={leaveFamilyPlanMutation.isPending}
              data-testid="button-confirm-leave-family"
            >
              Leave plan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>
                This action cannot be undone. This will permanently delete your account
                and remove all your data including:
              </p>
              <ul className="list-disc list-inside text-sm space-y-1">
                <li>All your check-ins and history</li>
                <li>Your connections with family and friends</li>
                <li>Your privacy settings and preferences</li>
                <li>Any alert subscriptions</li>
              </ul>
              {hasStoreSubscription && (
                <p className="text-sm rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  Deleting your account does not cancel your subscription. Apple and Google only
                  let you do that yourself, so cancel it in your {storeName} subscription settings
                  first, or you'll carry on being charged with no account to use.
                </p>
              )}
              <p className="font-medium pt-2">
                Type <span className="text-destructive font-bold">DELETE</span> to confirm:
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            placeholder="Type DELETE to confirm"
            value={deleteConfirmation}
            onChange={(e) => setDeleteConfirmation(e.target.value.toUpperCase())}
            className="my-2"
            data-testid="input-delete-confirmation"
          />
          <AlertDialogFooter>
            <AlertDialogCancel 
              onClick={() => setDeleteConfirmation("")}
              data-testid="button-cancel-delete"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteAccount}
              disabled={deleteConfirmation !== "DELETE" || isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete account
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Family Invite Dialog */}
      <AlertDialog open={showFamilyInviteDialog} onOpenChange={setShowFamilyInviteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Invite a family member</AlertDialogTitle>
            <AlertDialogDescription>
              They'll receive a text message with a link to join your plan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 my-2">
            <Input
              placeholder="Name"
              value={familyInviteName}
              onChange={(e) => setFamilyInviteName(e.target.value)}
              data-testid="input-family-invite-name"
            />
            <Input
              placeholder="Mobile number"
              value={familyInviteMobile}
              onChange={(e) => setFamilyInviteMobile(e.target.value)}
              data-testid="input-family-invite-mobile"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel 
              onClick={() => {
                setFamilyInviteName("");
                setFamilyInviteMobile("");
              }}
              data-testid="button-cancel-family-invite"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => createFamilyInviteMutation.mutate({ 
                name: familyInviteName, 
                mobile: familyInviteMobile 
              })}
              disabled={!familyInviteName.trim() || !familyInviteMobile.trim() || createFamilyInviteMutation.isPending}
              data-testid="button-send-family-invite"
            >
              {createFamilyInviteMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 mr-2" />
                  Send invite
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
