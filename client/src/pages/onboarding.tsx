import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Heart, Users, Shield, Check } from "lucide-react";

const slides = [
  {
    icon: Heart,
    title: "Welcome to Check-In",
    description: "A private space to check in on your wellbeing and stay connected with people who care about you.",
  },
  {
    icon: Shield,
    title: "Your privacy matters",
    description: "Your check-ins are only shared with people you trust. No public profiles, no strangers, no algorithms.",
  },
  {
    icon: Users,
    title: "Stay connected",
    description: "Invite friends and family to see how you're doing. Get notified when someone might need support.",
  },
  {
    icon: Check,
    title: "Check in daily",
    description: "A simple Green, Amber, or Red check-in helps you track your wellbeing and lets your people know you're OK.",
    disclaimer: true,
  },
];

export default function OnboardingPage() {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [, setLocation] = useLocation();

  const isLastSlide = currentSlide === slides.length - 1;
  const slide = slides[currentSlide];
  const Icon = slide.icon;

  const handleNext = () => {
    if (isLastSlide) {
      setLocation("/check-in");
    } else {
      setCurrentSlide(currentSlide + 1);
    }
  };

  const handleSkip = () => {
    setLocation("/check-in");
  };

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex items-center justify-between mb-8">
        <div className="flex gap-1.5">
          {slides.map((_, index) => (
            <div
              key={index}
              className={`h-1.5 w-8 rounded-full transition-colors ${
                index <= currentSlide ? "bg-primary" : "bg-muted"
              }`}
            />
          ))}
        </div>
        {!isLastSlide && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSkip}
            data-testid="button-skip"
          >
            Skip
          </Button>
        )}
      </div>

      <div className="flex-1 flex flex-col items-center justify-center text-center max-w-sm mx-auto">
        <div className="w-24 h-24 rounded-full bg-primary/10 flex items-center justify-center mb-8">
          <Icon className="w-12 h-12 text-primary" />
        </div>
        
        <h1 className="text-2xl font-headline font-bold text-foreground mb-4">
          {slide.title}
        </h1>
        
        <p className="text-muted-foreground leading-relaxed">
          {slide.description}
        </p>

        {"disclaimer" in slide && slide.disclaimer && (
          <div className="mt-6 p-4 bg-muted/50 rounded-lg">
            <p className="text-xs text-muted-foreground">
              <strong>Important:</strong> Check-In is not a crisis response service or medical tool. 
              If you're in immediate danger, please contact emergency services.
            </p>
          </div>
        )}
      </div>

      <div className="mt-auto pt-6 max-w-sm mx-auto w-full">
        <Button
          className="w-full h-12"
          onClick={handleNext}
          data-testid="button-onboarding-next"
        >
          {isLastSlide ? "Start checking in" : "Continue"}
        </Button>
      </div>
    </div>
  );
}
