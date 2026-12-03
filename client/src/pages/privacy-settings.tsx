import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ChevronLeft, Loader2, Eye, Shield, Bell, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { PersonalConnection, User, PrivacySettings } from "@shared/schema";

interface ConnectionWithUser extends PersonalConnection {
  connectedUser?: User;
}

export default function PrivacySettingsPage() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: privacySettings, isLoading: loadingPrivacy } = useQuery<PrivacySettings>({
    queryKey: ["/api/privacy"],
    enabled: !!user,
  });

  const { data: connections } = useQuery<ConnectionWithUser[]>({
    queryKey: ["/api/connections"],
    enabled: !!user,
  });

  const { data: alertSubscriptions } = useQuery<{ targetUserId: string; active: boolean }[]>({
    queryKey: ["/api/alerts"],
    enabled: !!user,
  });

  const acceptedConnections = connections?.filter(c => c.status === "ACCEPTED") || [];
  // Only include users with active subscriptions
  const subscribedUserIds = new Set(
    alertSubscriptions?.filter(a => a.active).map(a => a.targetUserId) || []
  );

  const updatePrivacyMutation = useMutation({
    mutationFn: async (data: Partial<PrivacySettings>) => {
      const res = await apiRequest("PUT", "/api/privacy", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/privacy"] });
      toast({
        title: "Settings saved",
        description: "Your privacy preferences have been updated.",
      });
    },
    onError: () => {
      toast({
        title: "Couldn't save settings",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const toggleAlertMutation = useMutation({
    mutationFn: async ({ userId, subscribe }: { userId: string; subscribe: boolean }) => {
      if (subscribe) {
        const res = await apiRequest("POST", "/api/alert-subscriptions", { targetUserId: userId });
        return res.json();
      } else {
        await apiRequest("DELETE", `/api/alert-subscriptions/${userId}`);
        return { success: true };
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/alerts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/alert-subscriptions"] });
    },
  });

  const handleToggle = (key: keyof PrivacySettings, value: boolean) => {
    updatePrivacyMutation.mutate({ [key]: value });
  };

  if (!user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-background pb-20 pt-4">
      <div className="max-w-md mx-auto px-4">
        <div className="flex items-center gap-3 mb-6">
          <Button 
            size="icon" 
            variant="ghost" 
            onClick={() => setLocation("/settings")}
            data-testid="button-back"
          >
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-headline font-bold text-foreground">Privacy Settings</h1>
            <p className="text-sm text-muted-foreground">Control who can see your check-ins</p>
          </div>
        </div>

        {loadingPrivacy ? (
          <Card className="p-4">
            <div className="animate-pulse space-y-4">
              <div className="h-12 bg-muted rounded" />
              <div className="h-12 bg-muted rounded" />
              <div className="h-12 bg-muted rounded" />
            </div>
          </Card>
        ) : (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Red Alert Subscriptions</CardTitle>
                <p className="text-sm text-muted-foreground">
                  Get notified when these people check in as struggling
                </p>
              </CardHeader>
              <CardContent className="space-y-2">
                {acceptedConnections.length > 0 ? (
                  acceptedConnections.map((connection) => {
                    const targetUserId = connection.userAId === user.id ? connection.userBId : connection.userAId;
                    const isSubscribed = subscribedUserIds.has(targetUserId);
                    
                    return (
                      <div 
                        key={connection.id}
                        className={`flex items-center justify-between p-3 rounded-lg transition-colors ${
                          isSubscribed ? "bg-primary/10" : ""
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <Avatar className="w-10 h-10">
                            <AvatarImage src={connection.connectedUser?.avatarUrl || undefined} />
                            <AvatarFallback>
                              {connection.connectedUser?.firstName?.[0] || "?"}
                              {connection.connectedUser?.lastName?.[0] || ""}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-medium">
                            {connection.connectedUser 
                              ? `${connection.connectedUser.firstName} ${connection.connectedUser.lastName}`
                              : "Unknown"}
                          </span>
                        </div>
                        <Checkbox
                          checked={isSubscribed}
                          onCheckedChange={(checked) => toggleAlertMutation.mutate({ 
                            userId: targetUserId, 
                            subscribe: checked === true 
                          })}
                          disabled={toggleAlertMutation.isPending}
                          data-testid={`checkbox-alert-${connection.id}`}
                        />
                      </div>
                    );
                  })
                ) : (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    Add connections to enable red alert notifications
                  </p>
                )}
              </CardContent>
            </Card>

            <div className="p-4 bg-muted/50 rounded-lg">
              <p className="text-xs text-muted-foreground text-center">
                Your privacy is important to us. Changes take effect immediately. 
                Even when sharing is off, emergency contacts may still be notified 
                if you check in as struggling.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
