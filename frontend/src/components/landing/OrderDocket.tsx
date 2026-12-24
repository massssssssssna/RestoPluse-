import { cn } from "@/lib/cn";

const STAMPS = [
  ["Ordered", "8:14 pm", "Table iPad"],
  ["Cooking", "8:15 pm", "Main kitchen"],
  ["Served", "8:29 pm", "Ali Raza"],
  ["Paid", "8:52 pm", "Cash"],
] as const;

/** One order as a printed docket: what was eaten, and who touched it when. */
export function OrderDocket({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("w-[300px] select-none", className)}>
      <div className="ticket-edge" />
      <div className="ticket-paper px-5 pt-3 pb-6">
        <div className="flex items-baseline justify-between">
          <span className="tabular-nums-mono text-[20px] font-bold">#1052</span>
          <span className="text-[13px] font-medium">Ground, T-04</span>
        </div>
        <div className="mt-3 space-y-1.5 border-y border-dashed border-paper-rule py-3 text-[14px]">
          <p className="flex justify-between"><span>2 Zinger Crunch</span><span className="tabular-nums-mono">1,380</span></p>
          <p className="flex justify-between"><span>1 Masala Fries</span><span className="tabular-nums-mono">520</span></p>
        </div>
        <p className="mt-3 flex items-baseline justify-between">
          <span className="text-[14px]">Total</span>
          <span className="tabular-nums-mono text-[20px] font-bold">PKR 1,900</span>
        </p>
        <table className="mt-4 w-full border-t border-dashed border-paper-rule text-[12.5px]">
          <tbody>
            {STAMPS.map(([what, at, who]) => (
              <tr key={what}>
                <td className="pt-2.5 font-semibold">{what}</td>
                <td className="tabular-nums-mono pt-2.5 text-paper-muted">{at}</td>
                <td className="pt-2.5 text-right text-paper-muted">{who}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
