import { forwardRef } from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, error, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "w-full rounded-xl border bg-white px-4 py-3 text-sm text-card-foreground",
        "placeholder:text-muted-foreground",
        "transition-colors",
        "focus:outline-none focus:ring-2 focus:ring-primary/20",
        error
          ? "border-destructive focus:border-destructive focus:ring-destructive/20"
          : "border-input focus:border-primary",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
);

Input.displayName = "Input";

export { Input };
