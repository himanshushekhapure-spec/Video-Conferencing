import { AuthCard } from "@/components/auth/auth-card";

interface AuthLayoutProps {
  children: React.ReactNode;
  className?: string;
}

export function AuthLayout({ children, className }: AuthLayoutProps) {
  return <AuthCard className={className}>{children}</AuthCard>;
}
