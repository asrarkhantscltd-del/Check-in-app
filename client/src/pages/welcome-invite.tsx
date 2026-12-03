import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, Gift, UserPlus, ArrowRight, AlertCircle, ExternalLink } from "lucide-react";
import { Logo } from "@/components/logo";
import { isNativePlatform, openExternalLink } from "@/lib/capacitor";

interface InviteDetails {
  id: string;
  inviteeName: string;
  inviteeMobile: string;
  willPayForInvitee: boolean;
  isFamilyInvite: boolean;
  inviteeHasAccount: boolean;
  inviter: {
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
  };
}

export default function WelcomeInvitePage() {
  const [, params] = useRoute("/welcome-invite/:inviteId");
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const inviteId = params?.inviteId;
  const [connectWithInviter, setConnectWithInviter] = useState(true);

  const { data: invite, isLoading, error } = useQuery<InviteDetails>({
    queryKey: [`/api/invites/${inviteId}`],
    enabled: !!inviteId,
  });

  const acceptMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/invites/${inviteId}/accept`);
      return res.json();
    },
    onSuccess: (data: { inviterName?: string | null }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/connections"] });
      toast({
        title: "You're connected",
        description: `You and ${data?.inviterName || invite?.inviter.firstName} can now see each other's check-ins.`,
      });
      setLocation("/connections");
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't accept the invite", description: err.message, variant: "destructive" });
    },
  });

  // Only registration has to happen on the web. Someone already signed in on
  // the app can accept right here, so don't bounce them out to a browser.
  if (isNativePlatform() && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-8 text-center">
          <div className="flex justify-center mb-4">
            <Logo size="md" />
          </div>
          <div>
            <h1 className="text-2xl font-headline font-bold text-foreground">Accept your invitation on the web</h1>
            <p className="text-sm text-muted-foreground mt-2">
              To accept this invitation and create your account, please visit our website.
            </p>
          </div>
          <div className="space-y-4">
            <Button
              className="w-full h-12"
              onClick={() => openExternalLink(`https://app.check-inapp.com/welcome-invite/${inviteId}`)}
            >
              <ExternalLink className="w-4 h-4 mr-2" />
              Go to app.check-inapp.com
            </Button>
            <p className="text-sm text-muted-foreground">
              Already have an account?{" "}
              <Button
                variant="link"
                className="p-0 h-auto text-primary font-medium"
                onClick={() => setLocation(`/login?next=/welcome-invite/${inviteId}`)}
              >
                Sign in
              </Button>
            </p>
          </div>
        </div>
      </div>
    );
  }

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
            <UserPlus className="w-8 h-8 text-muted-foreground" />
          </div>
          <h1 className="text-xl font-headline font-bold text-foreground mb-2">
            Invitation Not Found
          </h1>
          <p className="text-muted-foreground mb-6">
            This invitation link may have expired or is no longer valid.
          </p>
          <Button onClick={() => setLocation("/register")} data-testid="button-register-anyway">
            Register Anyway
          </Button>
        </div>
      </div>
    );
  }

  const inviterFullName = `${invite.inviter.firstName} ${invite.inviter.lastName}`;
  const initials = `${invite.inviter.firstName[0] || ""}${invite.inviter.lastName[0] || ""}`.toUpperCase();

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex-1 flex flex-col items-center justify-center max-w-sm mx-auto w-full">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-6">
            <Logo size="sm" />
          </div>
          <h1 className="text-2xl font-headline font-bold text-foreground mb-2">
            You're Invited!
          </h1>
          <p className="text-muted-foreground">
            Someone who cares about you wants to stay connected
          </p>
        </div>

        <Card className="w-full mb-8">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center text-center">
              <Avatar className="w-20 h-20 mb-4">
                <AvatarImage src={invite.inviter.avatarUrl || undefined} alt={inviterFullName} />
                <AvatarFallback className="text-xl bg-primary/10 text-primary">
                  {initials}
                </AvatarFallback>
              </Avatar>
              
              <h2 className="text-lg font-headline font-bold text-foreground mb-1">
                {inviterFullName}
              </h2>
              <p className="text-sm text-muted-foreground mb-4">
                has invited you to join Check-In
              </p>

              <div className="bg-muted/50 rounded-lg p-4 w-full mb-4">
                <p className="text-sm text-foreground">
                  {inviterFullName} wants to check in on your wellbeing and share how they're doing too. 
                  Check-In helps friends and family stay connected through simple daily check-ins.
                </p>
              </div>

              {invite.willPayForInvitee && (
                <Badge variant="secondary" className="gap-1">
                  <Gift className="w-3 h-3" />
                  {invite.inviter.firstName} is covering your subscription
                </Badge>
              )}
              
              <div className="w-full mt-4 pt-4 border-t">
                <div className="flex items-start space-x-3">
                  <Checkbox
                    id="connect-checkbox"
                    checked={connectWithInviter}
                    onCheckedChange={(checked) => setConnectWithInviter(checked === true)}
                    data-testid="checkbox-connect-with-inviter"
                  />
                  <div className="flex flex-col">
                    <label 
                      htmlFor="connect-checkbox" 
                      className="text-sm font-medium text-foreground cursor-pointer"
                    >
                      Connect with {invite.inviter.firstName}
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Share your daily check-ins with each other
                    </p>
                  </div>
                </div>
                
                {!connectWithInviter && (
                  <div className="flex items-start gap-2 mt-3 p-3 bg-amber-50 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-800">
                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 flex-shrink-0" />
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      You won't be connected with {invite.inviter.firstName} when you register. You can always send them a connection request later.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Someone who already has an account can't register again, so they
            accept here instead. Sending them to /register told them their
            number was taken and lost the invite. */}
        {invite.inviteeHasAccount ? (
          <div className="w-full space-y-4">
            {isAuthenticated ? (
              <Button
                className="w-full h-12"
                onClick={() => acceptMutation.mutate()}
                disabled={acceptMutation.isPending}
                data-testid="button-accept-invite"
              >
                {acceptMutation.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4 mr-2" />
                )}
                Connect with {invite.inviter.firstName}
              </Button>
            ) : (
              <Button
                className="w-full h-12"
                onClick={() => setLocation(`/login?next=/welcome-invite/${inviteId}`)}
                data-testid="button-login-to-accept"
              >
                Log in to accept
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            )}
            <p className="text-xs text-center text-muted-foreground">
              You already have a Check-In account on this number, so signing in is all it takes.
            </p>
          </div>
        ) : (
          <>
            <div className="w-full space-y-4">
              <Button
                className="w-full h-12"
                onClick={() => setLocation(`/register?invite=${inviteId}&mobile=${encodeURIComponent(invite.inviteeMobile)}&name=${encodeURIComponent(invite.inviteeName)}&connect=${connectWithInviter}`)}
                data-testid="button-accept-invite"
              >
                Accept Invitation
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>

              <p className="text-xs text-center text-muted-foreground">
                {connectWithInviter
                  ? `By joining, you'll be connected with ${invite.inviter.firstName} and can start sharing your daily wellbeing check-ins.`
                  : "You'll be able to use Check-In and connect with others later."
                }
              </p>
            </div>

            <div className="mt-8">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLocation(`/login?next=/welcome-invite/${inviteId}`)}
                data-testid="link-already-have-account"
              >
                Already have an account? Sign in
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
