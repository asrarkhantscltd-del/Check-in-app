import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Heart } from "lucide-react";

export default function LandingPage() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <div className="flex flex-col items-center text-center max-w-sm w-full">
        <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mb-6">
          <Heart className="w-10 h-10 text-primary" />
        </div>
        
        <h1 className="text-3xl font-semibold text-foreground mb-2" data-testid="text-landing-title">
          Check-In
        </h1>
        <p className="text-muted-foreground mb-10" data-testid="text-landing-subtitle">
          Stay connected with the people who care
        </p>

        <div className="w-full space-y-3">
          <Button 
            className="w-full h-12" 
            onClick={() => setLocation("/register")}
            data-testid="button-sign-up"
          >
            Sign up
          </Button>
          
          <Button 
            variant="outline" 
            className="w-full h-12" 
            onClick={() => setLocation("/login")}
            data-testid="button-sign-in"
          >
            Sign in
          </Button>
        </div>
      </div>
    </div>
  );
}
