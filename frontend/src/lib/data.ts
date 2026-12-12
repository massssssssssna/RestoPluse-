"use client";

/**
 * The one place screens get data from.
 * NEXT_PUBLIC_API_MODE=django -> live Django store; otherwise the offline mock store.
 * Both expose the same `useDemo()` state shape and the same async `demo.*` actions.
 */
import { IS_LIVE } from "@/lib/api/client";
import { demo as mock, useDemo as useMockDemo } from "@/lib/mock/store";
import type { DemoState, LoyaltyCustomer } from "@/lib/mock/seed";
import { live, useLiveState, useSocketStatus } from "@/lib/live/store";
import type { SocketStatus } from "@/lib/live/socket";

type Actions = typeof live;

/** Mock actions are synchronous; wrap them so callers can always `await`. */
const mockActions = Object.fromEntries(
  Object.entries(mock).map(([name, fn]) => [name, (...args: unknown[]) => Promise.resolve((fn as (...a: unknown[]) => unknown)(...args))])
) as unknown as Actions;

mockActions.lookupLoyalty = async (phone: string): Promise<LoyaltyCustomer | null> => {
  void phone; // mock loyalty customers are already in state.loyalty
  return null;
};

export const demo: Actions = IS_LIVE ? live : mockActions;
export const useDemo: () => DemoState = IS_LIVE ? useLiveState : useMockDemo;
export { IS_LIVE };

/** Websocket health for the "Live" pill. Mock mode is always "live" (tabs sync through localStorage). */
export const useConnection: () => SocketStatus = IS_LIVE ? useSocketStatus : () => "live";
