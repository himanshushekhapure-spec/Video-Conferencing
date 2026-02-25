import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const statusBadgeVariants = cva(
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
  {
    variants: {
      variant: {
        completed: "bg-green-100 text-green-800",
        scheduled: "bg-blue-100 text-blue-800",
        cancelled: "bg-red-100 text-red-800",
        "in-progress": "bg-amber-100 text-amber-800",
      },
    },
    defaultVariants: {
      variant: "completed",
    },
  }
);

const STATUS_VARIANT_MAP: Record<string, "completed" | "scheduled" | "cancelled" | "in-progress"> = {
  completed: "completed",
  scheduled: "scheduled",
  cancelled: "cancelled",
  "in-progress": "in-progress",
};

export interface StatusBadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof statusBadgeVariants> {
  children: React.ReactNode;
}

function StatusBadge({ className, variant, children, ...props }: StatusBadgeProps) {
  const statusKey = (typeof children === "string" ? children : "")
    .toLowerCase()
    .replace(/\s+/g, "-");
  const resolvedVariant = variant ?? STATUS_VARIANT_MAP[statusKey] ?? "completed";

  return (
    <span
      className={cn(statusBadgeVariants({ variant: resolvedVariant }), className)}
      {...props}
    >
      {children}
    </span>
  );
}

export { StatusBadge, statusBadgeVariants };
