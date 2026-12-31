import { useEffect, useState } from "react";
import { invoke } from "./api.ts";
import { FITS, fitOf, type Fit, type Hardware } from "./fit.ts";

let asked: Promise<Hardware> | undefined; // it doesn't change while the launcher is open

/** Tells how a model that needs some bytes would run here; null until it's known. */
export function useFit(): (need: number) => Fit | null {
  const [hardware, setHardware] = useState<Hardware>();
  useEffect(() => {
    // Without it there are only no labels.
    (asked ??= invoke<Hardware>("hardware")).then(setHardware, () => {});
  }, []);
  return (need) => (hardware ? fitOf(need, hardware) : null);
}

export function FitLabel({ need }: { need: number }) {
  const fit = useFit()(need);
  return fit && <p className={`fit ${fit}`} title={FITS[fit].about}>{FITS[fit].label}</p>;
}
