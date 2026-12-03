import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import { CheckInButton } from "@/components/check-in-button";
import { SupportPanel } from "@/components/support-panel";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { CheckInStatus, CheckIn } from "@shared/schema";
import { CheckInSkeleton } from "@/components/loading-skeleton";
import { Loader2, Send, Camera, X, History, Phone } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { Logo } from "@/components/logo";
import { PhotoViewer } from "@/components/photo-viewer";
import { Link } from "wouter";
import heic2any from "heic2any";

// V1 Status labels (spec section 6.4)
const V1_STATUS_LABELS = {
  GREEN: "Great",
  AMBER: "OK",
  RED: "Need support",
} as const;

export default function CheckInPage() {
  const [selectedStatus, setSelectedStatus] = useState<CheckInStatus | null>(null);
  const [note, setNote] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [showSupportPanel, setShowSupportPanel] = useState(false);
  const [viewerPhoto, setViewerPhoto] = useState<string | null>(null);
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: todayCheckIn, isLoading } = useQuery<CheckIn | null>({
    queryKey: ["/api/checkins/today"],
    enabled: !!user,
  });

  const { data: checkInHistory } = useQuery<CheckIn[]>({
    queryKey: ["/api/checkins", user?.id],
    enabled: !!user?.id,
  });

  const submitMutation = useMutation({
    mutationFn: async (data: { status: CheckInStatus; note?: string; imageUrl?: string }) => {
      const res = await apiRequest("POST", "/api/checkins", data);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/checkins/today"] });
      queryClient.invalidateQueries({ queryKey: ["/api/checkins", user?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
      toast({
        title: "Check-in recorded",
        description: "Your connections can now see how you're doing.",
      });
      
      if (data.status === "RED") {
        setShowSupportPanel(true);
      }
      
      setSelectedStatus(null);
      setNote("");
      setPhotoPreview(null);
    },
    onError: () => {
      toast({
        title: "Something went wrong",
        description: "Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleStatusSelect = (status: CheckInStatus) => {
    setSelectedStatus(status);
  };

  const handleSubmit = () => {
    // V1: Prevent double-tap submissions
    if (!selectedStatus || submitMutation.isPending) return;
    submitMutation.mutate({
      status: selectedStatus,
      note: note.trim() || undefined,
      imageUrl: photoPreview || undefined,
    });
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      let processedFile: Blob = file;
      
      const isHeic = file.type === "image/heic" || 
                     file.type === "image/heif" || 
                     file.name.toLowerCase().endsWith(".heic") ||
                     file.name.toLowerCase().endsWith(".heif");
      
      if (isHeic) {
        try {
          const convertedBlob = await heic2any({
            blob: file,
            toType: "image/jpeg",
            quality: 0.8,
          });
          processedFile = Array.isArray(convertedBlob) ? convertedBlob[0] : convertedBlob;
        } catch (error) {
          toast({
            title: "Could not process image",
            description: "Please try a different photo format.",
            variant: "destructive",
          });
          return;
        }
      }
      
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result as string);
      };
      reader.readAsDataURL(processedFile);
    }
  };

  const today = format(new Date(), "EEEE, MMMM d");

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background pb-20 pt-4">
        <div className="max-w-md mx-auto px-4">
          <div className="mb-8">
            <p className="text-sm text-muted-foreground">{today}</p>
            <h1 className="text-2xl font-headline font-bold text-foreground">How are you today?</h1>
          </div>
          <CheckInSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20 pt-4">
      <div className="max-w-md mx-auto px-4">
        {/* V1: Header with logo and SOS button (spec section 7.1) */}
        <div className="flex items-center justify-between mb-4">
          <Logo size="sm" />
          <Link href="/helplines">
            <Button 
              variant="destructive" 
              size="sm" 
              className="gap-1.5"
              data-testid="button-sos"
            >
              <Phone className="w-4 h-4" />
              SOS
            </Button>
          </Link>
        </div>
        <div className="mb-6">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{today}</p>
          <h1 className="text-2xl font-headline font-bold text-foreground">
            How are you feeling today?
          </h1>
        </div>

        <div className="space-y-3">
            {/* V1 Status labels and icons (spec sections 6.4, 6.5) */}
            <CheckInButton
              status="GREEN"
              label={V1_STATUS_LABELS.GREEN}
              description="Feeling great"
              isSelected={selectedStatus === "GREEN"}
              onClick={() => handleStatusSelect("GREEN")}
              disabled={submitMutation.isPending}
            />
            <CheckInButton
              status="AMBER"
              label={V1_STATUS_LABELS.AMBER}
              description="Managing, but could be better"
              isSelected={selectedStatus === "AMBER"}
              onClick={() => handleStatusSelect("AMBER")}
              disabled={submitMutation.isPending}
            />
            <CheckInButton
              status="RED"
              label={V1_STATUS_LABELS.RED}
              description="Really having a hard time"
              isSelected={selectedStatus === "RED"}
              onClick={() => handleStatusSelect("RED")}
              disabled={submitMutation.isPending}
            />

            {selectedStatus && (
              <div className="space-y-4 pt-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
                <div className="bg-card border border-card-border rounded-xl p-4 space-y-4">
                  <h3 className="font-medium text-foreground">Add details (optional)</h3>
                  
                  <div>
                    <label htmlFor="note" className="text-sm text-muted-foreground mb-2 block">
                      How are you feeling?
                    </label>
                    <Textarea
                      id="note"
                      placeholder="Share more about how you're doing..."
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="min-h-[100px] resize-none"
                      data-testid="input-checkin-note"
                    />
                  </div>

                  <div>
                    <label className="text-sm text-muted-foreground mb-2 block">
                      Add a photo
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        type="file"
                        accept="image/*"
                        id="photo-input"
                        className="hidden"
                        onChange={handlePhotoChange}
                        data-testid="input-photo"
                      />
                      <Button 
                        variant="outline" 
                        type="button"
                        onClick={() => document.getElementById('photo-input')?.click()}
                        data-testid="button-add-photo"
                      >
                        <Camera className="w-4 h-4 mr-2" />
                        Choose Photo
                      </Button>
                      {photoPreview && (
                        <div className="relative">
                          <img 
                            src={photoPreview} 
                            alt="Preview" 
                            className="w-12 h-12 rounded-md object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => setPhotoPreview(null)}
                            className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground rounded-full p-0.5"
                            data-testid="button-remove-photo"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                </div>

                <Button
                  className="w-full h-12"
                  onClick={handleSubmit}
                  disabled={submitMutation.isPending}
                  data-testid="button-submit-checkin"
                >
                  {submitMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4 mr-2" />
                      Submit check-in
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>

        {/* Check-in History */}
        {checkInHistory && checkInHistory.length > 0 && (
          <div className="mt-8">
            <div className="flex items-center gap-2 mb-4">
              <History className="w-5 h-5 text-muted-foreground" />
              <h2 className="text-lg font-headline font-bold text-foreground">Your history</h2>
            </div>
            <div className="space-y-2">
              {checkInHistory.slice(0, 10).map((checkIn) => (
                <Card key={checkIn.id} className="p-3 rounded-2xl" data-testid={`checkin-history-${checkIn.id}`}>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={checkIn.status as CheckInStatus} size="sm" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-foreground">
                        {checkIn.status === "GREEN" ? "Great" : checkIn.status === "AMBER" ? "OK" : "Need Support"}
                      </p>
                      {checkIn.note && (
                        <p className="text-xs text-muted-foreground truncate">{checkIn.note}</p>
                      )}
                    </div>
                    {checkIn.imageUrl && (
                      <img 
                        src={checkIn.imageUrl} 
                        alt="Check-in photo" 
                        className="w-10 h-10 rounded-md object-cover flex-shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
                        onClick={() => setViewerPhoto(checkIn.imageUrl)}
                        data-testid={`history-photo-${checkIn.id}`}
                      />
                    )}
                    <div className="text-right flex-shrink-0">
                      <p className="text-xs text-muted-foreground">
                        {format(new Date(checkIn.createdAt), "MMM d")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDistanceToNow(new Date(checkIn.createdAt), { addSuffix: true })}
                      </p>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

        <p className="text-xs text-center text-muted-foreground mt-8 px-4">
          Check-In is a wellbeing check-in tool, not a crisis service. If you're in immediate 
          danger, please contact emergency services.
        </p>
      </div>

      {showSupportPanel && (
        <SupportPanel onClose={() => setShowSupportPanel(false)} />
      )}

      {viewerPhoto && (
        <PhotoViewer
          photos={[viewerPhoto]}
          open={!!viewerPhoto}
          onOpenChange={(open) => !open && setViewerPhoto(null)}
        />
      )}
    </div>
  );
}
