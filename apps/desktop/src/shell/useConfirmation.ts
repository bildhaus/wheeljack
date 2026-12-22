import { useCallback, useRef, useState } from "react";
import type { ConfirmationRequest } from "./types";

/** Asks the person to confirm an action in a dialog and resolves with the answer. */
export function useConfirmation() {
  const [confirmation, setConfirmation] = useState<ConfirmationRequest>();
  const confirmationRef = useRef<ConfirmationRequest | undefined>(undefined);

  const requestConfirmation = useCallback((title: string, message: string, confirmLabel?: string) => {
    if (confirmationRef.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const request = { title, message, confirmLabel, resolve };
      confirmationRef.current = request;
      setConfirmation(request);
    });
  }, []);

  const completeConfirmation = useCallback((confirmed: boolean) => {
    const request = confirmationRef.current;
    if (!request) return;
    confirmationRef.current = undefined;
    setConfirmation(undefined);
    request.resolve(confirmed);
  }, []);

  return {
    confirmation, requestConfirmation, completeConfirmation,
  };
}
