import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "./status-badge";
import { PhotoViewer } from "./photo-viewer";
import { formatDistanceToNow } from "date-fns";
import type { FeedItem } from "@shared/schema";
import { cn } from "@/lib/utils";
import { Clock, Phone, MessageSquare, Heart, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

interface FeedCardProps {
  item: FeedItem;
  onClick?: () => void;
}

function getInitials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

/**
 * Short relative time for the feed: "4h", "3d", "2w".
 * "about 4 hours ago" is accurate but wide enough to squeeze the name column
 * until people's names truncate, and in a list where every row carries one the
 * short form reads perfectly well.
 */
function shortTimeAgo(date: Date): string {
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 52) return `${weeks}w`;
  return `${Math.floor(days / 365)}y`;
}

export function FeedCard({ item, onClick }: FeedCardProps) {
  const { user, checkIn, isOwnCheckIn, missedCheckIn, hoursSinceLastCheckIn, careCount, activityEvent, lapseTimestamp } = item;
  const initials = getInitials(user.firstName, user.lastName);
  const fullName = isOwnCheckIn ? "You" : `${user.firstName} ${user.lastName}`;
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);

  // When the card is about a check-in that's the time it was posted; on a
  // missed-check-in card it's when they were last seen.
  const timestamp = checkIn?.createdAt ?? (missedCheckIn && lapseTimestamp ? lapseTimestamp : null);

  const handlePhotoClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPhotoViewerOpen(true);
  };

  const handleCall = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (user.mobile) {
      window.location.href = `tel:${user.mobile}`;
    }
  };

  const handleText = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (user.mobile) {
      window.location.href = `sms:${user.mobile}`;
    }
  };

  if (activityEvent) {
    return (
      <Card
        className="p-4 rounded-2xl bg-primary/5 border-primary/20"
        data-testid={`feed-activity-${activityEvent.id}`}
      >
        <div className="flex items-center gap-4">
          <div className="relative flex-shrink-0">
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <UserCheck className="w-6 h-6 text-primary" />
            </div>
          </div>
          
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-foreground">{fullName} joined</h3>
              <span className="text-xs text-muted-foreground flex-shrink-0">
                {formatDistanceToNow(new Date(activityEvent.createdAt), { addSuffix: true })}
              </span>
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              {activityEvent.message || `${fullName} has joined Check-In and connected with you!`}
            </p>
          </div>
        </div>
      </Card>
    );
  }
  
  return (
    <Card
      className={cn(
        "p-4 rounded-2xl hover-elevate active-elevate-2 cursor-pointer transition-transform",
        onClick && "cursor-pointer"
      )}
      onClick={onClick}
      data-testid={`feed-card-${user.id}`}
    >
      <div className="flex items-center gap-4">
        <div className="relative flex-shrink-0">
          <Avatar className="w-12 h-12">
            <AvatarImage src={user.avatarUrl || undefined} alt={fullName} />
            <AvatarFallback className="bg-primary/10 text-primary font-medium">
              {initials}
            </AvatarFallback>
          </Avatar>
          {checkIn && (
            <div className="absolute -bottom-1 -right-1">
              <StatusBadge status={checkIn.status as "GREEN" | "AMBER" | "RED"} size="sm" />
            </div>
          )}
        </div>
        
        <div className="flex-1 min-w-0">
          {/* Name and the contact buttons only. The timestamp lives in the
              right-hand column so every card lines up the same way. It used to
              sit here, and on a connection's card the name, two buttons and the
              time were too wide, so the time wrapped onto its own line and left
              a gap that your own cards never had. */}
          <div className="flex items-center gap-2">
            <h3 className="font-headline font-bold text-foreground truncate">{fullName}</h3>
            {!isOwnCheckIn && user.mobile && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 flex-shrink-0"
                  onClick={handleText}
                  data-testid={`text-button-${user.id}`}
                >
                  <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 flex-shrink-0"
                  onClick={handleCall}
                  data-testid={`call-button-${user.id}`}
                >
                  <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
              </>
            )}
          </div>
          
          {missedCheckIn && !checkIn && (
            <div className="mt-0.5">
              <Badge variant="outline" className="text-xs gap-1 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-700 mb-1">
                <Clock className="w-3 h-3" />
                Hasn't checked in
              </Badge>
              <p className="text-sm text-muted-foreground mt-1">
                No check-in for {hoursSinceLastCheckIn && hoursSinceLastCheckIn >= 48 ? Math.floor(hoursSinceLastCheckIn / 24) + " days" : "48+ hours"}
              </p>
            </div>
          )}
          
          {checkIn && (
            <div className="mt-0.5">
              <p className="text-sm text-muted-foreground">
                Checked in as{" "}
                <span className={cn(
                  "font-medium",
                  checkIn.status === "GREEN" && "text-checkin-green",
                  checkIn.status === "AMBER" && "text-checkin-amber",
                  checkIn.status === "RED" && "text-checkin-red"
                )}>
                  {checkIn.status === "GREEN" ? "Great" : checkIn.status === "AMBER" ? "OK" : "Need Support"}
                </span>
              </p>
              {checkIn.note && (
                <p className="text-sm text-muted-foreground truncate">{checkIn.note}</p>
              )}
            </div>
          )}
          
          {!checkIn && !missedCheckIn && (
            <p className="text-sm text-muted-foreground italic mt-0.5">No check-in yet</p>
          )}
          
          {careCount !== undefined && careCount > 0 && (
            <div className="flex items-center gap-1 mt-1 text-checkin-green" data-testid={`care-count-${checkIn?.id}`}>
              <Heart className="w-3.5 h-3.5 fill-current" />
              <span className="text-xs font-medium">
                {careCount} {careCount === 1 ? "person cares" : "people care"}
              </span>
            </div>
          )}
        </div>

        {/* One right-hand column for every card: the time, and the photo under
            it when there is one. */}
        {(timestamp || checkIn?.imageUrl) && (
          <div className="flex flex-col items-end gap-1 flex-shrink-0">
            {timestamp && (
              <span
                className="text-xs text-muted-foreground whitespace-nowrap"
                title={formatDistanceToNow(new Date(timestamp), { addSuffix: true })}
              >
                {shortTimeAgo(new Date(timestamp))}
              </span>
            )}
            {checkIn?.imageUrl && (
              <img
                src={checkIn.imageUrl}
                alt="Check-in photo"
                className="w-12 h-12 rounded-md object-cover cursor-pointer hover:opacity-80 transition-opacity"
                onClick={handlePhotoClick}
                data-testid={`feed-photo-${checkIn.id}`}
              />
            )}
          </div>
        )}
      </div>

      {checkIn?.imageUrl && (
        <PhotoViewer
          photos={[checkIn.imageUrl]}
          open={photoViewerOpen}
          onOpenChange={setPhotoViewerOpen}
        />
      )}
    </Card>
  );
}
