import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { Loader2, Users, AlertCircle, UserPlus } from "lucide-react";
import { Logo } from "@/components/logo";

interface InviteDetails {
  id: string;
  inviteeName: string;
  inviteeMobile: string;
  isFamilyInvite: boolean;
  inviteeHasAccount: boolean;
  inviter: {
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
  };
}

interface OwnSubscription {
  plan: string | null;
  status: string;
  store: string | null;
  currentPeriodEndAt: string | null;
}

// apiRequest throws an ApiError carrying the status, code and parsed body, so
// the cases can be told apart (already subscribed, plan full, wrong account).
function parseApiError(error: Error): {
  status: number;
  code?: string;
  message: string;
  ownSubscription?: OwnSubscription;
} {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
      ownSubscription: error.body?.ownSubscription,
    };
  }
  return { status: 0, message: error.message };
}

function formatRenewalDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export default function JoinFamilyPage() {
  const [, params] = useRoute("/join-family/:inviteId");
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const inviteId = params?.inviteId;
  const [showOwnPlanWarning, setShowOwnPlanWarning] = useState(false);
  const [ownRenewalDate, setOwnRenewalDate] = useState<string | null>(null);

  const { data: invite, isLoading, error } = useQuery<InviteDetails>({
    queryKey: [`/api/invites/${inviteId}`],
    enabled: !!inviteId,
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: async (confirmReplaceOwnPlan: boolean) => {
      const res = await apiRequest("POST", `/api/family/invites/${inviteId}/accept`, {
        confirmReplaceOwnPlan,
      });
      return res.json();
    },
    onSuccess: () => {
      setShowOwnPlanWarning(false);
      queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
      queryClient.invalidateQueries({ queryKey: ["/api/account-state"] });
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      toast({
        title: "You're on the family plan",
        description: `${invite?.inviter.firstName} is covering your Check-In subscription.`,
      });
      setLocation("/check-in");
    },
    onError: (err: Error) => {
      const { code, message, ownSubscription } = parseApiError(err);
      // They pay for themselves today, so confirm before moving them across.
      if (code === "OWN_SUBSCRIPTION_ACTIVE") {
        setOwnRenewalDate(formatRenewalDate(ownSubscription?.currentPeriodEndAt));
        setShowOwnPlanWarning(true);
        return;
      }
      setShowOwnPlanWarning(false);
      toast({ title: "Couldn't join the plan", description: message, variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" />
          <p className="mt-4 text-muted-foreground">Loading your invitation...</p>
        </div>
      </div>
    );
  }

  if (error || !invite) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <div className="text-center max-w-sm">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-headline font-bold text-foreground mb-2">Invitation not found</h1>
          <p className="text-muted-foreground mb-6">
            This invitation may have expired or already been used. Ask them to send you a new one.
          </p>
          <Button onClick={() => setLocation("/check-in")} data-testid="button-back-home">
            Go to Check-In
          </Button>
        </div>
      </div>
    );
  }

  // A regular connection invite doesn't belong on this screen.
  if (!invite.isFamilyInvite) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <div className="text-center max-w-sm">
          <h1 className="text-xl font-headline font-bold text-foreground mb-2">This isn't a family plan invite</h1>
          <p className="text-muted-foreground mb-6">
            {invite.inviter.firstName} invited you to connect on Check-In rather than join their plan.
          </p>
          <Button
            onClick={() => setLocation(`/welcome-invite/${inviteId}`)}
            data-testid="button-open-invite"
          >
            Open the invite
          </Button>
        </div>
      </div>
    );
  }

  const inviterFullName = `${invite.inviter.firstName} ${invite.inviter.lastName}`.trim();
  const initials = `${invite.inviter.firstName[0] || ""}${invite.inviter.lastName[0] || ""}`.toUpperCase();

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-6">
            <Logo size="sm" />
          </div>
          <h1 className="text-2xl font-headline font-bold text-foreground mb-2">Join the family plan</h1>
          <p className="text-muted-foreground">
            {invite.inviter.firstName} wants to cover your Check-In subscription
          </p>
        </div>

        <Card className="w-full mb-8">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center text-center">
              <Avatar className="w-20 h-20 mb-4">
                <AvatarImage src={invite.inviter.avatarUrl || undefined} alt={inviterFullName} />
                <AvatarFallback className="text-xl bg-primary/10 text-primary">{initials}</AvatarFallback>
              </Avatar>

              <h2 className="text-lg font-headline font-bold text-foreground mb-1">{inviterFullName}</h2>
              <p className="text-sm text-muted-foreground mb-4">has invited you onto their family plan</p>

              <div className="bg-muted/50 rounded-lg p-4 w-full">
                <p className="text-sm text-foreground">
                  You'll get full access to Check-In, paid for by {invite.inviter.firstName}, and the two of
                  you will be connected so you can see each other's check-ins.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="w-full space-y-4">
          {/* Family invites all arrive on this one link now, so this screen has
              to serve someone brand new as well. The registration details are
              passed along here in the browser, never in the text message. */}
          {!invite.inviteeHasAccount && !isAuthenticated ? (
            <>
              <Button
                className="w-full h-12"
                onClick={() =>
                  setLocation(
                    `/register?invite=${inviteId}&mobile=${encodeURIComponent(invite.inviteeMobile)}&name=${encodeURIComponent(invite.inviteeName)}`
                  )
                }
                data-testid="button-create-account"
              >
                <UserPlus className="w-4 h-4 mr-2" />
                Create your account
              </Button>
              <p className="text-sm text-muted-foreground text-center">
                Already have a Check-In account?{" "}
                <button
                  type="button"
                  className="text-primary font-medium underline-offset-2 hover:underline"
                  onClick={() => setLocation(`/login?next=/join-family/${inviteId}`)}
                  data-testid="button-login-instead"
                >
                  Sign in
                </button>
              </p>
            </>
          ) : isAuthenticated ? (
            <Button
              className="w-full h-12"
              onClick={() => acceptMutation.mutate(false)}
              disabled={acceptMutation.isPending}
              data-testid="button-accept-family-invite"
            >
              {acceptMutation.isPending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Users className="w-4 h-4 mr-2" />
              )}
              Join {invite.inviter.firstName}'s plan
            </Button>
          ) : (
            <>
              <Button
                className="w-full h-12"
                onClick={() => setLocation(`/login?next=/join-family/${inviteId}`)}
                data-testid="button-login-to-accept"
              >
                Log in to accept
              </Button>
              <p className="text-sm text-muted-foreground text-center">
                This invite went to a number that already has a Check-In account, so sign in with it to
                accept.
              </p>
            </>
          )}
        </div>
      </div>

      <AlertDialog open={showOwnPlanWarning} onOpenChange={setShowOwnPlanWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>You already pay for Check-In</AlertDialogTitle>
            <AlertDialogDescription>
              Joining moves you onto {invite.inviter.firstName}'s plan straight away. It can't cancel your
              own subscription, so turn that off in the App Store or Google Play or you'll keep paying for
              both.
              {ownRenewalDate && (
                <>
                  {" "}
                  Yours runs until <span className="font-medium text-foreground">{ownRenewalDate}</span>,
                  so you may prefer to accept nearer that date. The invite is valid for 14 days.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-join">Not now</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => acceptMutation.mutate(true)}
              disabled={acceptMutation.isPending}
              data-testid="button-confirm-join"
            >
              Join anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
