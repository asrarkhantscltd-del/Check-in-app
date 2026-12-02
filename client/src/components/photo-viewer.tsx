import { useState, useEffect } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

interface PhotoViewerProps {
  photos: string[];
  initialIndex?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PhotoViewer({ photos, initialIndex = 0, open, onOpenChange }: PhotoViewerProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  // Handle Android back button / browser back
  useEffect(() => {
    if (!open) return;
    
    const handlePopState = () => {
      onOpenChange(false);
    };
    
    // Push a state so back button closes the viewer instead of navigating
    window.history.pushState({ photoViewer: true }, '');
    window.addEventListener('popstate', handlePopState);
    
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [open, onOpenChange]);

  const handlePrevious = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : photos.length - 1));
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => (prev < photos.length - 1 ? prev + 1 : 0));
  };

  const handleClose = () => {
    // Go back in history to remove the state we pushed
    if (window.history.state?.photoViewer) {
      window.history.back();
    }
    onOpenChange(false);
  };

  if (photos.length === 0) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className="max-w-3xl max-h-[90vh] p-0 bg-black/95 border-none overflow-auto"
        onClick={(e) => {
          // Close when clicking on backdrop (not on the image)
          if (e.target === e.currentTarget) {
            handleClose();
          }
        }}
      >
        <div className="relative flex items-center justify-center min-h-[50vh]">
          {/* Large, prominent close button */}
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-4 right-4 z-50 w-12 h-12 rounded-full bg-black/70 text-white hover:bg-black/90 border border-white/30"
            onClick={handleClose}
            data-testid="button-close-photo-viewer"
          >
            <X className="w-7 h-7" />
          </Button>

          {photos.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-2 z-10 text-white hover:bg-white/20"
              onClick={handlePrevious}
              data-testid="button-photo-previous"
            >
              <ChevronLeft className="w-6 h-6" />
            </Button>
          )}

          <img
            src={photos[currentIndex]}
            alt={`Photo ${currentIndex + 1} of ${photos.length}`}
            className="max-w-full object-contain"
            data-testid="img-photo-viewer"
          />

          {photos.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 z-10 text-white hover:bg-white/20"
              onClick={handleNext}
              data-testid="button-photo-next"
            >
              <ChevronRight className="w-6 h-6" />
            </Button>
          )}

          {photos.length > 1 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2">
              {photos.map((_, index) => (
                <button
                  key={index}
                  className={`w-2 h-2 rounded-full transition-colors ${
                    index === currentIndex ? "bg-white" : "bg-white/40"
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentIndex(index);
                  }}
                  data-testid={`button-photo-dot-${index}`}
                />
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
