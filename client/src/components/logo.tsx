import logo from "@/assets/logo.png";

interface LogoProps {
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function Logo({ className = "", size = "md" }: LogoProps) {
  const logoSrc = logo;
  
  const sizeClasses = {
    sm: "h-12",
    md: "h-20",
    lg: "h-28",
  };
  
  return (
    <img 
      src={logoSrc} 
      alt="Check-In" 
      className={`${sizeClasses[size]} w-auto object-contain ${className}`}
      data-testid="img-logo"
    />
  );
}
