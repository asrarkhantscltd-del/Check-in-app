import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Phone, RefreshCw, LogOut } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

export default function VerifyPage() {
  const [, setLocation] = useLocation();
  const { user, setUser, isAuthenticated } = useAuth();
  const { toast } = useToast();

  // Redirect to login if not authenticated, or to home if already verified
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setLocation("/login");
    } else if (user.mobileVerified) {
      setLocation("/home");
    }
  }, [isAuthenticated, user, setLocation]);
  const [code, setCode] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);

  const handleVerify = async () => {
    if (!user) {
      setLocation("/login");
      return;
    }
    
    if (code.length !== 4) {
      toast({
        title: "Invalid code",
        description: "Please enter the 4-digit code sent to your mobile.",
        variant: "destructive",
      });
      return;
    }

    setIsVerifying(true);
    try {
      const response = await apiRequest("POST", "/api/auth/verify", {
        code,
      });
      const data = await response.json();

      if (data.verified && data.user) {
        setUser(data.user);
        toast({
          title: "Mobile verified",
          description: "Your mobile number has been verified successfully.",
        });
        setLocation("/home");
      }
    } catch (error) {
      toast({
        title: "Verification failed",
        description: error instanceof Error ? error.message : "Invalid or expired code. Please try again.",
        variant: "destructive",
      });
      setCode("");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResendCode = async () => {
    if (!user) {
      setLocation("/login");
      return;
    }
    
    setIsResending(true);
    try {
      await apiRequest("POST", "/api/auth/resend-code", {});
      toast({
        title: "Code sent",
        description: "A new verification code has been sent to your mobile.",
      });
      setCode("");
    } catch (error) {
      toast({
        title: "Failed to resend code",
        description: "Please wait a moment and try again.",
        variant: "destructive",
      });
    } finally {
      setIsResending(false);
    }
  };

  const maskedMobile = user?.mobile 
    ? user.mobile.slice(0, 4) + "****" + user.mobile.slice(-3)
    : "your mobile";

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Phone className="w-8 h-8 text-primary" />
          </div>
          <CardTitle className="text-xl">Verify your mobile</CardTitle>
          <CardDescription>
            Enter the 4-digit code sent to {maskedMobile}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex justify-center">
            <InputOTP
              maxLength={4}
              value={code}
              onChange={setCode}
              data-testid="input-verification-code"
            >
              <InputOTPGroup>
                <InputOTPSlot index={0} />
                <InputOTPSlot index={1} />
                <InputOTPSlot index={2} />
                <InputOTPSlot index={3} />
              </InputOTPGroup>
            </InputOTP>
          </div>

          <Button
            className="w-full h-12"
            onClick={handleVerify}
            disabled={code.length !== 4 || isVerifying}
            data-testid="button-verify"
          >
            {isVerifying ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Verifying...
              </>
            ) : (
              "Verify"
            )}
          </Button>

          <div className="text-center">
            <p className="text-sm text-muted-foreground mb-2">
              Didn't receive the code?
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResendCode}
              disabled={isResending}
              data-testid="button-resend-code"
            >
              {isResending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Sending...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Resend code
                </>
              )}
            </Button>
          </div>
          
          <div className="pt-4 border-t">
            <p className="text-sm text-muted-foreground text-center mb-2">
              Wrong number or need to start over?
            </p>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => {
                setUser(null);
                setLocation("/login");
              }}
              data-testid="button-logout-verify"
            >
              <LogOut className="w-4 h-4 mr-2" />
              Log out and try again
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
