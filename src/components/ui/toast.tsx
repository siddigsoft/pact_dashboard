
import * as React from "react"
import * as ToastPrimitives from "@radix-ui/react-toast"
import { cva, type VariantProps } from "class-variance-authority"
import { X, CheckCircle2, AlertTriangle, AlertCircle, Info } from "lucide-react"
import { cn } from "@/lib/utils"

const ToastProvider = ToastPrimitives.Provider

const viewportVariants = cva(
  "fixed z-[100] flex max-h-screen w-full flex-col-reverse gap-2 p-4",
  {
    variants: {
      position: {
        'top-right': 'top-0 right-0 md:max-w-[400px]',
        'top-center': 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 md:max-w-[420px]',
        'bottom-right': 'bottom-0 right-0 md:max-w-[420px]',
        'bottom-left': 'bottom-0 left-0 md:max-w-[420px]',
        'top-left': 'top-0 left-0 md:max-w-[420px]',
      },
    },
    defaultVariants: {
      position: 'top-right',
    },
  }
)

const ToastViewport = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Viewport>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport> & 
  VariantProps<typeof viewportVariants>
>(({ className, position, ...props }, ref) => (
  <ToastPrimitives.Viewport
    ref={ref}
    className={cn(viewportVariants({ position }), className)}
    {...props}
  />
))
ToastViewport.displayName = ToastPrimitives.Viewport.displayName

const toastVariants = cva(
  "group pointer-events-auto relative w-full overflow-hidden rounded-xl border border-l-4 bg-white p-4 pr-12 text-slate-900 shadow-lg dark:bg-neutral-900 dark:text-slate-100",
  {
    variants: {
      variant: {
        default: "border-slate-200 border-l-[#1D3461] dark:border-neutral-700 dark:border-l-sky-400",
        success: "border-emerald-200 border-l-emerald-600 dark:border-emerald-900 dark:border-l-emerald-500",
        destructive: "border-rose-200 border-l-rose-600 dark:border-rose-900 dark:border-l-rose-500",
        warning: "border-amber-200 border-l-amber-500 dark:border-amber-900 dark:border-l-amber-500",
        info: "border-sky-200 border-l-sky-600 dark:border-sky-900 dark:border-l-sky-500",
        siddig: "border-slate-200 border-l-[#1D3461] dark:border-neutral-700 dark:border-l-sky-400",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root> &
    VariantProps<typeof toastVariants>
>(({ className, variant, ...props }, ref) => {
  return (
    <ToastPrimitives.Root
      ref={ref}
      className={cn(
        toastVariants({ variant }),
        "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-4",
        "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-8",
        "motion-reduce:animate-none",
        className
      )}
      {...props}
    />
  )
})
Toast.displayName = ToastPrimitives.Root.displayName

const ToastIcon = ({ variant }: { variant?: "default" | "success" | "destructive" | "warning" | "info" | "siddig" }) => {
  const icons = {
    default: [Info, "bg-slate-100 text-[#1D3461] dark:bg-neutral-800 dark:text-sky-300"],
    success: [CheckCircle2, "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"],
    destructive: [AlertCircle, "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"],
    warning: [AlertTriangle, "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"],
    info: [Info, "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"],
    siddig: [Info, "bg-slate-100 text-[#1D3461] dark:bg-neutral-800 dark:text-sky-300"],
  } as const
  const [Icon, tone] = icons[variant || "default"]
  return (
    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", tone)}>
      <Icon aria-hidden className="h-4 w-4" />
    </span>
  )
}

const ToastAction = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Action>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Action> & { "data-testid"?: string; "aria-label"?: string }
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Action
    ref={ref}
    className={cn(
      "inline-flex min-h-9 min-w-[80px] shrink-0 items-center justify-center rounded-lg px-4 text-xs font-semibold transition-colors",
      "bg-[#0F2041] text-white hover:bg-[#1D3461] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white",
      "cursor-pointer",
      className
    )}
    data-testid={props["data-testid"] || "button-toast-action"}
    aria-label={props["aria-label"] || "Toast action"}
    {...props}
  />
))
ToastAction.displayName = ToastPrimitives.Action.displayName

const ToastClose = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Close>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Close>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Close
    ref={ref}
    className={cn(
      "absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full transition-colors",
      "text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800 dark:hover:text-slate-200",
      className
    )}
    toast-close=""
    data-testid="button-toast-close"
    aria-label="Close notification"
    {...props}
  >
    <X className="h-4 w-4" />
  </ToastPrimitives.Close>
))
ToastClose.displayName = ToastPrimitives.Close.displayName

const ToastTitle = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Title>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Title
    ref={ref}
    className={cn("text-sm font-semibold leading-tight", className)}
    {...props}
  />
))
ToastTitle.displayName = ToastPrimitives.Title.displayName

const ToastDescription = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Description>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Description
    ref={ref}
    className={cn("max-h-[40vh] overflow-y-auto text-xs leading-relaxed text-slate-600 dark:text-slate-300", className)}
    {...props}
  />
))
ToastDescription.displayName = ToastPrimitives.Description.displayName

type ToastProps = React.ComponentPropsWithoutRef<typeof Toast>

type ToastActionElement = React.ReactElement<typeof ToastAction>

export {
  type ToastProps,
  type ToastActionElement,
  ToastProvider,
  ToastViewport,
  Toast,
  ToastTitle,
  ToastDescription,
  ToastClose,
  ToastAction,
  ToastIcon,
}
