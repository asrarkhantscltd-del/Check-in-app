import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "./status-badge";
import { PhotoViewer } from "./photo-viewer";
import { formatDistanceToNow, format } from "date-fns";
import { Heart } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import type { FeedItem } from "@shared/schema";

interface CheckInDetailProps {
  item: FeedItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function getInitials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

export function CheckInDetail({ item, open, onOpenChange }: CheckInDetailProps) {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [localHasCared, setLocalHasCared] = useState<boolean | null>(null);
  const [localCareCount, setLocalCareCount] = useState<number | null>(null);

  const { user, checkIn, isOwnCheckIn } = item || {};

  // Reset local state when check-in changes
  useEffect(() => {
    setLocalHasCared(null);
    setLocalCareCount(null);
  }, [checkIn?.id]);
  
  const { data: careData } = useQuery<{ 
    careCount: number; 
    hasCared: boolean; 
    carers?: { id: string; firstName: string; lastName: string }[] 
  }>({
    queryKey: ["/api/cares", checkIn?.id],
    enabled: !!checkIn?.id && open,
  });

  // Sync local state with fetched data
  const hasCared = localHasCared ?? careData?.hasCared ?? false;
  const careCount = localCareCount ?? careData?.careCount ?? 0;

  const careMutation = useMutation({
    mutationFn: async (action: "add" | "remove") => {
      if (action === "add") {
        const res = await apiRequest("POST", `/api/cares/${checkIn?.id}`);
        return res.json();
      } else {
        const res = await apiRequest("DELETE", `/api/cares/${checkIn?.id}`);
        return res.json();
      }
    },
    onSuccess: (data) => {
      // Reset local state and let query data take over
      setLocalHasCared(null);
      setLocalCareCount(null);
      queryClient.invalidateQueries({ queryKey: ["/api/cares", checkIn?.id] });
      // Also refresh the feed so care count shows on the feed card
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    },
    onError: () => {
      // Revert local state on error
      setLocalHasCared(null);
      setLocalCareCount(null);
    },
  });

  const handleCareToggle = () => {
    if (!checkIn || !currentUser) return;
    
    const newHasCared = !hasCared;
    const newCareCount = newHasCared ? careCount + 1 : Math.max(careCount - 1, 0);
    
    // Optimistic update with local state
    setLocalHasCared(newHasCared);
    setLocalCareCount(newCareCount);
    
    careMutation.mutate(newHasCared ? "add" : "remove");
  };

  if (!item || !user) return null;

  const initials = getInitials(user.firstName, user.lastName);
  const fullName = isOwnCheckIn ? "You" : `${user.firstName} ${user.lastName}`;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md mx-auto max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="sr-only">Check-in Details</DialogTitle>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar className="w-14 h-14">
                <AvatarImage src={user.avatarUrl || undefined} alt={fullName} />
                <AvatarFallback className="bg-primary text-primary-foreground font-medium text-lg">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <h3 className="font-semibold text-foreground text-lg">{fullName}</h3>
                {checkIn && (
                  <p className="text-sm text-muted-foreground">
                    {format(new Date(checkIn.createdAt), "EEEE, d MMMM yyyy 'at' h:mm a")}
                  </p>
                )}
              </div>
            </div>

            {checkIn && (
              <div className="flex items-center gap-3">
                <StatusBadge status={checkIn.status as "GREEN" | "AMBER" | "RED"} size="lg" />
                <span className={cn(
                  "text-lg font-medium",
                  checkIn.status === "GREEN" && "text-checkin-green",
                  checkIn.status === "AMBER" && "text-checkin-amber",
                  checkIn.status === "RED" && "text-checkin-red"
                )}>
                  {checkIn.status === "GREEN" ? "Great" : 
                   checkIn.status === "AMBER" ? "OK" : "Need Support"}
                </span>
              </div>
            )}

            {checkIn?.note && (
              <div className="bg-muted/50 rounded-md p-3">
                <p className="text-foreground whitespace-pre-wrap">{checkIn.note}</p>
              </div>
            )}

            {checkIn?.imageUrl && (
              <div 
                className="cursor-pointer"
                onClick={() => setPhotoViewerOpen(true)}
                data-testid="button-view-photo"
              >
                <img 
                  src={checkIn.imageUrl} 
                  alt="Check-in photo" 
                  className="w-full rounded-md hover:opacity-90 transition-opacity"
                />
              </div>
            )}

            {checkIn && !isOwnCheckIn && currentUser && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t">
                <Button
                  variant={hasCared ? "default" : "outline"}
                  size="sm"
                  onClick={handleCareToggle}
                  disabled={careMutation.isPending}
                  className={cn(
                    "gap-2",
                    hasCared && "bg-checkin-green hover:bg-checkin-green/90 dark:bg-checkin-green dark:hover:bg-checkin-green/90 text-white"
                  )}
                  data-testid="button-care"
                >
                  <Heart className={cn("w-4 h-4", hasCared && "fill-current")} />
                  Care
                </Button>
                {careCount > 0 && (
                  <span className="text-sm text-muted-foreground">
                    {careCount} {careCount === 1 ? "person cares" : "people care"}
                  </span>
                )}
              </div>
            )}

            {checkIn && isOwnCheckIn && careCount > 0 && (
              <div className="pt-2 border-t">
                <div className="flex items-center gap-2 text-checkin-green">
                  <Heart className="w-4 h-4 fill-current" />
                  <span className="text-sm font-medium">
                    {careCount} {careCount === 1 ? "person cares" : "people care"}
                  </span>
                </div>
                {careData?.carers && careData.carers.length > 0 && (
                  <p className="text-sm text-muted-foreground mt-1">
                    {careData.carers.map(c => `${c.firstName} ${c.lastName}`).join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {checkIn?.imageUrl && (
        <PhotoViewer
          photos={[checkIn.imageUrl]}
          open={photoViewerOpen}
          onOpenChange={setPhotoViewerOpen}
        />
      )}
    </>
  );
}
