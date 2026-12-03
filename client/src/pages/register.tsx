import { useState, useEffect, useCallback } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/queryClient";
import { registrationSchema, type RegistrationData } from "@shared/schema";
import { Loader2, ArrowLeft, Check, X, ShieldCheck, Camera, User, CheckCircle2, Smartphone } from "lucide-react";
import { Logo } from "@/components/logo";
import { Checkbox } from "@/components/ui/checkbox";
import { isNativePlatform, openExternalLink } from "@/lib/capacitor";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

// Password strength calculation
function getPasswordStrength(password: string): { score: number; label: string; color: string } {
  if (!password) return { score: 0, label: "", color: "bg-muted" };
  
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password)) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^a-zA-Z0-9]/.test(password)) score++;
  
  if (score <= 2) return { score: 1, label: "Weak", color: "bg-red-500" };
  if (score <= 3) return { score: 2, label: "Fair", color: "bg-orange-500" };
  if (score <= 4) return { score: 3, label: "Good", color: "bg-yellow-500" };
  return { score: 4, label: "Strong", color: "bg-green-500" };
}

const countries = [
  "United Kingdom",
  "United States",
  "Canada",
  "Australia",
  "Ireland",
  "New Zealand",
  "---",
  "Afghanistan",
  "Albania",
  "Algeria",
  "Andorra",
  "Angola",
  "Antigua and Barbuda",
  "Argentina",
  "Armenia",
  "Austria",
  "Azerbaijan",
  "Bahamas",
  "Bahrain",
  "Bangladesh",
  "Barbados",
  "Belarus",
  "Belgium",
  "Belize",
  "Benin",
  "Bhutan",
  "Bolivia",
  "Bosnia and Herzegovina",
  "Botswana",
  "Brazil",
  "Brunei",
  "Bulgaria",
  "Burkina Faso",
  "Burundi",
  "Cabo Verde",
  "Cambodia",
  "Cameroon",
  "Central African Republic",
  "Chad",
  "Chile",
  "China",
  "Colombia",
  "Comoros",
  "Congo",
  "Costa Rica",
  "Croatia",
  "Cuba",
  "Cyprus",
  "Czech Republic",
  "Denmark",
  "Djibouti",
  "Dominica",
  "Dominican Republic",
  "Ecuador",
  "Egypt",
  "El Salvador",
  "Equatorial Guinea",
  "Eritrea",
  "Estonia",
  "Eswatini",
  "Ethiopia",
  "Fiji",
  "Finland",
  "France",
  "Gabon",
  "Gambia",
  "Georgia",
  "Germany",
  "Ghana",
  "Greece",
  "Grenada",
  "Guatemala",
  "Guinea",
  "Guinea-Bissau",
  "Guyana",
  "Haiti",
  "Honduras",
  "Hungary",
  "Iceland",
  "India",
  "Indonesia",
  "Iran",
  "Iraq",
  "Israel",
  "Italy",
  "Jamaica",
  "Japan",
  "Jordan",
  "Kazakhstan",
  "Kenya",
  "Kiribati",
  "Kuwait",
  "Kyrgyzstan",
  "Laos",
  "Latvia",
  "Lebanon",
  "Lesotho",
  "Liberia",
  "Libya",
  "Liechtenstein",
  "Lithuania",
  "Luxembourg",
  "Madagascar",
  "Malawi",
  "Malaysia",
  "Maldives",
  "Mali",
  "Malta",
  "Marshall Islands",
  "Mauritania",
  "Mauritius",
  "Mexico",
  "Micronesia",
  "Moldova",
  "Monaco",
  "Mongolia",
  "Montenegro",
  "Morocco",
  "Mozambique",
  "Myanmar",
  "Namibia",
  "Nauru",
  "Nepal",
  "Netherlands",
  "Nicaragua",
  "Niger",
  "Nigeria",
  "North Korea",
  "North Macedonia",
  "Norway",
  "Oman",
  "Pakistan",
  "Palau",
  "Palestine",
  "Panama",
  "Papua New Guinea",
  "Paraguay",
  "Peru",
  "Philippines",
  "Poland",
  "Portugal",
  "Qatar",
  "Romania",
  "Russia",
  "Rwanda",
  "Saint Kitts and Nevis",
  "Saint Lucia",
  "Saint Vincent and the Grenadines",
  "Samoa",
  "San Marino",
  "Sao Tome and Principe",
  "Saudi Arabia",
  "Senegal",
  "Serbia",
  "Seychelles",
  "Sierra Leone",
  "Singapore",
  "Slovakia",
  "Slovenia",
  "Solomon Islands",
  "Somalia",
  "South Africa",
  "South Korea",
  "South Sudan",
  "Spain",
  "Sri Lanka",
  "Sudan",
  "Suriname",
  "Sweden",
  "Switzerland",
  "Syria",
  "Taiwan",
  "Tajikistan",
  "Tanzania",
  "Thailand",
  "Timor-Leste",
  "Togo",
  "Tonga",
  "Trinidad and Tobago",
  "Tunisia",
  "Turkey",
  "Turkmenistan",
  "Tuvalu",
  "Uganda",
  "Ukraine",
  "United Arab Emirates",
  "Uruguay",
  "Uzbekistan",
  "Vanuatu",
  "Vatican City",
  "Venezuela",
  "Vietnam",
  "Yemen",
  "Zambia",
  "Zimbabwe",
];

// Helper to generate username from first and last name
function generateUsername(firstName: string, lastName: string): string {
  const combined = `${firstName}${lastName}`.toLowerCase().replace(/[^a-z0-9]/g, "");
  return combined.slice(0, 30); // Max 30 chars
}

export default function RegisterPage() {
  if (isNativePlatform()) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-8 text-center">
          <div className="flex justify-center mb-4">
            <Logo size="md" />
          </div>
          <div>
            <h1 className="text-2xl font-headline font-bold text-foreground">Create your account on the web</h1>
            <p className="text-sm text-muted-foreground mt-2">
              To create a new account, please visit our website. Once registered, you can sign in here.
            </p>
          </div>
          <div className="space-y-4">
            <Button
              className="w-full h-12"
              onClick={() => openExternalLink("https://app.check-inapp.com/register")}
            >
              Go to app.check-inapp.com
            </Button>
            <p className="text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link href="/login" className="text-primary font-medium hover:underline">
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    );
  }

  const [step, setStep] = useState(1);
  const [, setLocation] = useLocation();
  const { setUser } = useAuth();
  const { toast } = useToast();
  const [debouncedUsername, setDebouncedUsername] = useState("");
  const [usernameManuallyEdited, setUsernameManuallyEdited] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [prefilledFromInvite, setPrefilledFromInvite] = useState(false);
  const [connectWithInviter, setConnectWithInviter] = useState(true);
  const [pendingRegistrationId, setPendingRegistrationId] = useState<string | null>(null);
  const [registeredMobile, setRegisteredMobile] = useState<string>("");
  const [otpValue, setOtpValue] = useState("");
  const [inviteId, setInviteId] = useState<string | null>(null);
  const [isFamilyInvite, setIsFamilyInvite] = useState(false);
  const [inviterName, setInviterName] = useState<string | null>(null);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const form = useForm<RegistrationData>({
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      username: "",
      firstName: "",
      lastName: "",
      mobile: "",
      email: "",
      isAdultConfirmed: false,
      country: "",
      password: "",
      inviteCode: "",
    },
  });

  const watchedFirstName = form.watch("firstName");
  const watchedLastName = form.watch("lastName");
  const watchedUsername = form.watch("username");
  const watchedMobile = form.watch("mobile");
  const watchedCountry = form.watch("country");
  const watchedAdultConfirmed = form.watch("isAdultConfirmed");
  const watchedPassword = form.watch("password");
  const [debouncedMobile, setDebouncedMobile] = useState("");

  // Pre-fill form from invite URL params
  useEffect(() => {
    if (prefilledFromInvite) return;
    
    const params = new URLSearchParams(window.location.search);
    const mobile = params.get("mobile");
    const name = params.get("name");
    const connect = params.get("connect");
    const invite = params.get("invite");
    
    if (mobile || name || invite) {
      setPrefilledFromInvite(true);
      
      if (mobile) {
        form.setValue("mobile", mobile);
      }
      
      if (name) {
        const nameParts = name.trim().split(" ");
        if (nameParts.length >= 2) {
          form.setValue("firstName", nameParts[0]);
          form.setValue("lastName", nameParts.slice(1).join(" "));
        } else {
          // Single name - use it as first name, user will need to enter last name
          form.setValue("firstName", name);
          // Don't set lastName - leave it for user to fill in
        }
      }
      
      // Set connect preference from URL param (defaults to true)
      if (connect !== null) {
        setConnectWithInviter(connect === "true");
      }
      
      // Store invite ID for registration and check if it's a family invite
      if (invite) {
        setInviteId(invite);
        // Fetch invite details to check if it's a family invite and get inviter name
        fetch(`/api/invites/${invite}`)
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            // They already have an account, so there's nothing to register.
            // Send them to the screen where they sign in and accept instead.
            if (data?.isFamilyInvite && data?.inviteeHasAccount) {
              setLocation(`/join-family/${invite}`);
              return;
            }
            if (data?.isFamilyInvite) {
              setIsFamilyInvite(true);
            }
            if (data?.inviter) {
              setInviterName(`${data.inviter.firstName} ${data.inviter.lastName}`.trim());
            }
          })
          .catch(() => {}); // Ignore errors
      }
    }
  }, [form, prefilledFromInvite]);

  // Auto-suggest username when first/last name changes (if not manually edited)
  useEffect(() => {
    if (!usernameManuallyEdited && (watchedFirstName || watchedLastName)) {
      const suggested = generateUsername(watchedFirstName, watchedLastName);
      if (suggested && suggested.length >= 3) {
        form.setValue("username", suggested);
      }
    }
  }, [watchedFirstName, watchedLastName, usernameManuallyEdited, form]);

  // Debounce username for availability check
  useEffect(() => {
    // Reset debounced username if field drops below 3 chars
    if (!watchedUsername || watchedUsername.length < 3) {
      setDebouncedUsername("");
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedUsername(watchedUsername);
    }, 300);
    return () => clearTimeout(timer);
  }, [watchedUsername]);

  // Debounce mobile for availability check
  useEffect(() => {
    // Reset debounced mobile if field is too short
    if (!watchedMobile || watchedMobile.length < 10) {
      setDebouncedMobile("");
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedMobile(watchedMobile);
    }, 500);
    return () => clearTimeout(timer);
  }, [watchedMobile]);

  // Username availability check query
  const { data: usernameAvailability, isLoading: isCheckingUsername, isError: usernameCheckError } = useQuery({
    queryKey: ["/api/auth/username-availability", debouncedUsername],
    queryFn: async () => {
      if (!debouncedUsername || debouncedUsername.length < 3) return null;
      const res = await fetch(`/api/auth/username-availability?username=${encodeURIComponent(debouncedUsername)}`);
      if (!res.ok) throw new Error("Failed to check username");
      return res.json() as Promise<{ available: boolean; suggestion: string }>;
    },
    enabled: !!debouncedUsername && debouncedUsername.length >= 3,
    staleTime: 10000,
    retry: 1,
  });

  // Mobile availability check query
  // UK mobile number format regex
  const ukMobileRegex = /^(?:07\d{9}|447\d{9}|\+447\d{9})$/;
  const isValidMobileFormat = (mobile: string) => ukMobileRegex.test(mobile.replace(/[\s\-]/g, ''));

  const { data: mobileAvailability, isLoading: isCheckingMobileQuery } = useQuery({
    queryKey: ["/api/auth/check-mobile", debouncedMobile],
    queryFn: async () => {
      if (!debouncedMobile || debouncedMobile.length < 10) return null;
      // Don't check availability if format is invalid
      const cleanMobile = debouncedMobile.replace(/[\s\-]/g, '');
      if (!ukMobileRegex.test(cleanMobile)) {
        return { available: false, message: "Invalid UK mobile number format" };
      }
      const res = await fetch(`/api/auth/check-mobile?mobile=${encodeURIComponent(debouncedMobile)}`);
      if (!res.ok) throw new Error("Failed to check mobile");
      return res.json() as Promise<{ available: boolean; message?: string }>;
    },
    enabled: !!debouncedMobile && debouncedMobile.length >= 10,
    staleTime: 10000,
    retry: 1,
  });

  // Check if username is valid for progression
  const usernameIsValid = watchedUsername && 
    watchedUsername.length >= 3 && 
    debouncedUsername === watchedUsername && 
    !isCheckingUsername && 
    usernameAvailability?.available === true;

  // Check if mobile is valid for progression
  const mobileIsValid = !watchedMobile || 
    watchedMobile.length < 10 || 
    (debouncedMobile === watchedMobile && mobileAvailability?.available === true);

  // Apply suggested username
  const applySuggestion = useCallback(() => {
    if (usernameAvailability?.suggestion) {
      form.setValue("username", usernameAvailability.suggestion);
      setUsernameManuallyEdited(true);
    }
  }, [usernameAvailability, form]);

  // Step 1: Start registration with just mobile + names
  const startRegistrationMutation = useMutation({
    mutationFn: async (data: { mobile: string; firstName: string; lastName: string }) => {
      const payload = {
        ...data,
        connectWithInviter,
        inviteId: inviteId || undefined,
      };
      const res = await apiRequest("POST", "/api/auth/register/start", payload);
      return res.json();
    },
    onSuccess: (data) => {
      setPendingRegistrationId(data.pendingRegistrationId);
      setRegisteredMobile(data.mobile);
      setStep(2); // Move to OTP verification step
      toast({
        title: "Verification code sent",
        description: "Please enter the code we sent to your mobile.",
      });
    },
    onError: (error: Error) => {
      const errorMessage = error.message || "Please try again.";
      
      if (errorMessage.toLowerCase().includes("mobile") && errorMessage.toLowerCase().includes("already")) {
        form.setError("mobile", { 
          type: "manual", 
          message: "This mobile number is already registered. Please log in instead." 
        });
        setStep(1);
      } else if (errorMessage.toLowerCase().includes("username") && errorMessage.toLowerCase().includes("taken")) {
        form.setError("username", { 
          type: "manual", 
          message: "This username is already taken. Please choose another." 
        });
        setStep(1);
      } else {
        toast({
          title: "Registration failed",
          description: errorMessage,
          variant: "destructive",
        });
      }
    },
  });

  // Step 2: Verify OTP - just confirms mobile, doesn't create account yet
  const verifyOtpMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/auth/register/verify-otp", {
        pendingRegistrationId,
        code,
      });
      return res.json();
    },
    onSuccess: () => {
      setStep(3); // Move to profile completion step
      toast({
        title: "Mobile verified!",
        description: "Now let's complete your profile.",
      });
    },
    onError: (error: Error) => {
      const errorMessage = error.message || "Please try again.";
      toast({
        title: "Verification failed",
        description: errorMessage,
        variant: "destructive",
      });
      setOtpValue("");
    },
  });

  // Final step: Complete registration with all data
  const completeRegistrationMutation = useMutation({
    mutationFn: async (data: RegistrationData) => {
      const payload = {
        pendingRegistrationId,
        ...data,
        avatarUrl: photoPreview || undefined,
        connectWithInviter,
        inviteId: inviteId || undefined,
      };
      const res = await apiRequest("POST", "/api/auth/register/complete", payload);
      return res.json();
    },
    onSuccess: async (data) => {
      setUser(data.user, data.token);

      // Build success message based on invite connection
      let successDescription = "Your account is ready.";
      if (connectWithInviter && inviterName) {
        successDescription = `You're now connected with ${inviterName}.`;
      } else if (isFamilyInvite && inviterName) {
        successDescription = `You're connected to ${inviterName}'s family plan.`;
      }
      
      // Check if user already has a subscription (e.g., from sponsored invite or family link)
      if (data.hasSubscription || isFamilyInvite) {
        toast({
          title: "Account created!",
          description: successDescription,
        });
        setLocation("/");
        return;
      }
      
      // Redirect to plan selection page
      toast({
        title: "Account created!",
        description: inviterName && connectWithInviter 
          ? `Connected with ${inviterName}. Now choose your subscription plan.`
          : "Now choose your subscription plan.",
      });
      setLocation("/choose-plan");
    },
    onError: (error: Error) => {
      const errorMessage = error.message || "Please try again.";
      toast({
        title: "Registration failed",
        description: errorMessage,
        variant: "destructive",
      });
    },
  });

  // Resend OTP
  const resendOtpMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/register/resend", {
        pendingRegistrationId,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Code resent",
        description: "A new verification code has been sent to your mobile.",
      });
      setOtpValue("");
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to resend",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: RegistrationData) => {
    completeRegistrationMutation.mutate(data);
  };

  const nextStep = async () => {
    // Step 3: Validate username, adult confirmation, country
    const fieldsToValidate = step === 3
      ? ["username", "isAdultConfirmed", "country"] as const
      : [];

    const isValid = await form.trigger(fieldsToValidate);
    
    // For step 3, ensure username is fully validated
    if (isValid && step === 3) {
      // Check if username check is still in progress or hasn't been done
      if (isCheckingUsername || debouncedUsername !== watchedUsername) {
        toast({
          title: "Please wait",
          description: "Checking username availability...",
        });
        return;
      }
      
      // Check for username check error
      if (usernameCheckError) {
        form.setError("username", { 
          type: "manual", 
          message: "Unable to verify username. Please try again." 
        });
        return;
      }
      
      // Check if username is taken
      if (!usernameAvailability?.available) {
        form.setError("username", { 
          type: "manual", 
          message: "This username is taken. Try a different one." 
        });
        return;
      }
    }
    
    if (isValid) {
      setStep(step + 1);
    }
  };

  const prevStep = () => {
    setStep(step - 1);
  };

  return (
    <div className="min-h-screen bg-background flex flex-col p-4">
      <div className="flex items-center gap-4 mb-8">
        {step === 4 && isFamilyInvite ? (
          <div className="w-9 h-9" />
        ) : step > 1 ? (
          <Button size="icon" variant="ghost" onClick={prevStep} data-testid="button-back">
            <ArrowLeft className="w-5 h-5" />
          </Button>
        ) : (
          <Link href="/login">
            <Button size="icon" variant="ghost" data-testid="button-back-to-login">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
        )}
        <div className="flex-1">
          <div className="flex gap-1">
            {[1, 2, 3, 4].map((s) => (
              <div
                key={s}
                className={`h-1 flex-1 rounded-full ${
                  s <= step ? "bg-primary" : "bg-muted"
                }`}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground mt-2">Step {step} of 4</p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 flex flex-col max-w-sm mx-auto w-full">
          {step === 1 && (
            <div className="space-y-6">
              <div className="text-center">
                <div className="flex justify-center mb-4">
                  <Logo size="sm" />
                </div>
                <h1 className="text-2xl font-headline font-bold text-foreground">Create your account</h1>
                <p className="text-sm text-muted-foreground mt-2">
                  We'll verify your mobile number first
                </p>
              </div>

              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="firstName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First name</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="Your first name"
                          className="h-12"
                          data-testid="input-first-name"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="lastName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Last name</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          placeholder="Your last name"
                          className="h-12"
                          data-testid="input-last-name"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="mobile"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Mobile number</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            {...field}
                            type="tel"
                            inputMode="numeric"
                            placeholder="07700 900000"
                            className="h-12 pr-10"
                            data-testid="input-mobile"
                          />
                          {watchedMobile && watchedMobile.length >= 10 && (
                            <div className="absolute right-3 top-1/2 -translate-y-1/2">
                              {isCheckingMobileQuery || debouncedMobile !== watchedMobile ? (
                                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                              ) : mobileAvailability?.available === false ? (
                                <X className="w-4 h-4 text-destructive" />
                              ) : mobileAvailability?.available === true ? (
                                <Check className="w-4 h-4 text-green-500" />
                              ) : null}
                            </div>
                          )}
                        </div>
                      </FormControl>
                      {watchedMobile && watchedMobile.length >= 10 && mobileAvailability?.available === false && (
                        <p className="text-sm text-destructive flex items-center gap-1 mt-1">
                          <X className="w-3 h-3" />
                          {mobileAvailability?.message === "Invalid UK mobile number format" 
                            ? "Please enter a valid UK mobile number (e.g. 07123456789)"
                            : "This mobile number is already registered. Please log in instead."}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <Button
                type="button"
                className="w-full h-12"
                onClick={() => {
                  startRegistrationMutation.mutate({
                    mobile: form.getValues("mobile"),
                    firstName: form.getValues("firstName"),
                    lastName: form.getValues("lastName"),
                  });
                }}
                disabled={
                  !watchedFirstName?.trim() ||
                  !watchedLastName?.trim() ||
                  !watchedMobile?.trim() ||
                  isCheckingMobileQuery ||
                  mobileAvailability?.available === false ||
                  startRegistrationMutation.isPending
                }
                data-testid="button-verify-mobile"
              >
                {startRegistrationMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Sending verification code...
                  </>
                ) : (
                  <>
                    <Smartphone className="w-4 h-4 mr-2" />
                    Verify mobile number
                  </>
                )}
              </Button>

              {/* Show helper message when button is disabled due to missing fields */}
              {(!watchedFirstName?.trim() || !watchedLastName?.trim() || !watchedMobile?.trim()) && 
               mobileAvailability?.available !== false && (
                <p className="text-xs text-center text-muted-foreground mt-2">
                  Please fill in all fields above to continue
                </p>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-headline font-bold text-foreground">Verify your mobile</h1>
                <p className="text-sm text-muted-foreground mt-2">
                  We sent a 6-digit code to <span className="font-medium">{registeredMobile}</span>
                </p>
              </div>

              <div className="flex flex-col items-center space-y-6">
                <InputOTP
                  maxLength={6}
                  value={otpValue}
                  onChange={(value) => setOtpValue(value)}
                  data-testid="input-otp"
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>

                <p className="text-sm text-muted-foreground text-center">
                  Enter the code to verify your mobile number
                </p>
              </div>

              <Button
                type="button"
                className="w-full h-12"
                onClick={() => {
                  if (otpValue.length === 6) {
                    verifyOtpMutation.mutate(otpValue);
                  }
                }}
                disabled={otpValue.length !== 6 || verifyOtpMutation.isPending}
                data-testid="button-verify-otp"
              >
                {verifyOtpMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    Continue
                  </>
                )}
              </Button>

              <div className="text-center">
                <p className="text-sm text-muted-foreground mb-2">
                  Didn't receive the code?
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => resendOtpMutation.mutate()}
                  disabled={resendOtpMutation.isPending}
                  data-testid="button-resend-otp"
                >
                  {resendOtpMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    "Resend code"
                  )}
                </Button>
              </div>

              <div className="text-center pt-4 border-t">
                <p className="text-xs text-muted-foreground mb-2">
                  Wrong mobile number?
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPendingRegistrationId(null);
                    setOtpValue("");
                    setStep(1);
                  }}
                  data-testid="button-start-over"
                >
                  Start over
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-headline font-bold text-foreground">Complete your profile</h1>
                <p className="text-sm text-muted-foreground mt-2">
                  A few more details about you
                </p>
              </div>

              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Username</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            {...field}
                            placeholder="Choose a username"
                            className="h-12 pr-10"
                            data-testid="input-username"
                            onChange={(e) => {
                              setUsernameManuallyEdited(true);
                              field.onChange(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""));
                            }}
                          />
                          {watchedUsername && watchedUsername.length >= 3 && (
                            <div className="absolute right-3 top-1/2 -translate-y-1/2">
                              {isCheckingUsername ? (
                                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                              ) : usernameCheckError ? (
                                <X className="w-4 h-4 text-amber-500" />
                              ) : usernameAvailability?.available ? (
                                <Check className="w-4 h-4 text-green-600" />
                              ) : usernameAvailability !== null ? (
                                <X className="w-4 h-4 text-red-500" />
                              ) : null}
                            </div>
                          )}
                        </div>
                      </FormControl>
                      {usernameAvailability && !usernameAvailability.available && usernameAvailability.suggestion && (
                        <FormDescription className="flex items-center gap-2">
                          <span className="text-red-500">Taken.</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-auto p-0 underline"
                            onClick={applySuggestion}
                            data-testid="button-use-suggestion"
                          >
                            Use "{usernameAvailability.suggestion}" instead?
                          </Button>
                        </FormDescription>
                      )}
                      {usernameCheckError && (
                        <FormDescription className="text-amber-500">
                          Unable to check availability. Please try again.
                        </FormDescription>
                      )}
                      {usernameAvailability?.available && !usernameCheckError && (
                        <FormDescription className="text-green-600">
                          Available
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email (optional)</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="email"
                          placeholder="your@email.com"
                          className="h-12"
                          data-testid="input-email"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="isAdultConfirmed"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0 rounded-md border p-4">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="checkbox-adult-confirmed"
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel className="cursor-pointer">
                          I confirm I am 18 years or older
                        </FormLabel>
                        <FormDescription className="text-xs">
                          You must be at least 18 to use this service
                        </FormDescription>
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="country"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Country</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger className="h-12" data-testid="select-country">
                            <SelectValue placeholder="Select your country" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="max-h-[300px]">
                          {countries.map((country, index) => 
                            country === "---" ? (
                              <div key={`separator-${index}`} className="h-px bg-border my-1" />
                            ) : (
                              <SelectItem key={country} value={country}>
                                {country}
                              </SelectItem>
                            )
                          )}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="space-y-2">
                  <label className="text-sm font-medium">Profile photo (optional)</label>
                  <p className="text-xs text-muted-foreground">
                    Recommended so your connections know who you are
                  </p>
                  <div className="flex items-center gap-4 pt-2">
                    <Avatar className="w-20 h-20">
                      <AvatarImage src={photoPreview || undefined} />
                      <AvatarFallback className="bg-muted">
                        <User className="w-8 h-8 text-muted-foreground" />
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col gap-2">
                      <input
                        type="file"
                        accept="image/*"
                        id="profile-photo-input"
                        className="hidden"
                        onChange={handlePhotoChange}
                        data-testid="input-profile-photo"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => document.getElementById('profile-photo-input')?.click()}
                        data-testid="button-choose-photo"
                      >
                        <Camera className="w-4 h-4 mr-2" />
                        {photoPreview ? "Change photo" : "Add photo"}
                      </Button>
                      {photoPreview && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setPhotoPreview(null)}
                          className="text-muted-foreground"
                          data-testid="button-remove-photo"
                        >
                          <X className="w-4 h-4 mr-2" />
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

              </div>

              <Button
                type="button"
                className="w-full h-12"
                onClick={nextStep}
                disabled={
                  !watchedUsername?.trim() ||
                  !watchedCountry ||
                  !watchedAdultConfirmed ||
                  isCheckingUsername ||
                  usernameCheckError ||
                  (usernameAvailability !== null && !usernameAvailability?.available)
                }
                data-testid="button-continue-to-password"
              >
                Continue
              </Button>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-headline font-bold text-foreground">Secure your account</h1>
                <p className="text-sm text-muted-foreground mt-2">
                  Create a password to protect your check-ins
                </p>
              </div>

              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => {
                    const strength = getPasswordStrength(field.value);
                    return (
                      <FormItem>
                        <FormLabel>Password</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            type="password"
                            placeholder="At least 8 characters"
                            className="h-12"
                            data-testid="input-password"
                          />
                        </FormControl>
                        {field.value && (
                          <div className="space-y-2">
                            <div className="flex gap-1">
                              {[1, 2, 3, 4].map((level) => (
                                <div
                                  key={level}
                                  className={`h-1 flex-1 rounded-full transition-colors ${
                                    level <= strength.score ? strength.color : "bg-muted"
                                  }`}
                                  data-testid={`password-strength-bar-${level}`}
                                />
                              ))}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <ShieldCheck className={`w-3.5 h-3.5 ${
                                strength.score >= 3 ? "text-green-600" : 
                                strength.score >= 2 ? "text-yellow-600" : "text-muted-foreground"
                              }`} />
                              <span className={`text-xs ${
                                strength.score >= 3 ? "text-green-600" : 
                                strength.score >= 2 ? "text-yellow-600" : "text-muted-foreground"
                              }`} data-testid="text-password-strength">
                                {strength.label}
                              </span>
                            </div>
                          </div>
                        )}
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />

                </div>

              <div className="bg-muted/50 rounded-lg p-4">
                <p className="text-xs text-muted-foreground">
                  By creating an account, you agree that Check-In is a wellbeing tool, not a crisis 
                  service. Your check-ins are private and shared only with people you connect with.
                </p>
              </div>

              <Button
                type="button"
                className="w-full h-12"
                disabled={!watchedPassword || watchedPassword.length < 8 || completeRegistrationMutation.isPending}
                onClick={() => {
                  // Submit directly without full form validation 
                  // (fields already validated in their respective steps)
                  const formData = form.getValues();
                  completeRegistrationMutation.mutate(formData);
                }}
                data-testid="button-create-account"
              >
                {completeRegistrationMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Creating account...
                  </>
                ) : (
                  "Create account"
                )}
              </Button>
            </div>
          )}
        </form>
      </Form>
    </div>
  );
}
