import Link from "next/link";
import { cn } from "@/lib/utils";

interface AuthCardProps {
  children: React.ReactNode;
  className?: string;
  logoHref?: string;
  logoText?: string;
}

export function AuthCard({
  children,
  className,
  logoHref = "/",
  logoText = "Cognify Meet",
}: AuthCardProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] px-4 py-8 sm:py-12">
      <div
        className={cn(
          "w-full max-w-[420px] rounded-2xl bg-card p-6 sm:p-8",
          "shadow-[0_4px_6px_-1px_rgba(0,0,0,0.07),0_2px_4px_-2px_rgba(0,0,0,0.07)]",
          className
        )}
      >
        <Link
          href={logoHref}
          className="mb-8 inline-block text-xl font-semibold text-card-foreground transition-opacity hover:opacity-80"
        >
          {logoText}
        </Link>
        {children}
      </div>
    </div>
  );
}
